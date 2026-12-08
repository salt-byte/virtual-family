// pack_validator.gd 逐行照译（见 CONVENTIONS.md）。
// Structural and cross-reference checks for a loaded Pack.
// Errors are formatted "<file>: <entry id>: <message>".
//
// 整数/浮点：Godot 的 `x is int` 在这里检查的都是 Pack 载入时 _as_int / _deep_ints / _coerce_like 转过的字段，
// 那些字段「整数值 ⇔ int」，所以用 _is_int（Number.isInteger 且 < 1e15）对得上；`is int or is float` → _is_num（typeof number）。
// 报错文字里 str() 原始 JSON 值时用 _s（Godot 读进来的数字是 float，写成 "3.0"）；转过 int 的（site、market、services…）用 gd.str。

import * as gd from './gd.js';
import { Pack } from './pack.js';
import { WishSystem } from './wish_system.js';
import { AskSystem } from './ask_system.js';
import { StorySystem } from './story_system.js';
import { BirthSystem } from './birth_system.js';
import { FestivalSystem } from './festival_system.js';
import { LetterSystem } from './letter_system.js';
import { MarketSystem } from './market_system.js';
import { ServiceSystem } from './service_system.js';

const G = gd.get;
const isD = gd.isDict;
const isA = Array.isArray;
const isS = (v) => typeof v === 'string';
const isB = (v) => typeof v === 'boolean';

// Godot 的 Variant 类型标记（REQUIRED 用）。
const TYPE_NIL = 'nil', TYPE_BOOL = 'bool', TYPE_STRING = 'string', TYPE_ARRAY = 'array', TYPE_DICTIONARY = 'dictionary';
// typeof(v)：数字 JS 分不出 int/float，这里都给 'number'（REQUIRED 里没有要求 TYPE_INT/TYPE_FLOAT 的字段，不影响结果）。
function _typeof(v) {
  if (v === null || v === undefined) return TYPE_NIL;
  if (isB(v)) return TYPE_BOOL;
  if (isS(v)) return TYPE_STRING;
  if (isA(v)) return TYPE_ARRAY;
  if (isD(v)) return TYPE_DICTIONARY;
  if (typeof v === 'number') return 'number';
  return 'object';
}

// `v is int`（只用在载入时转过 int 的值上，见文件头）。
function _is_int(v) {
  return typeof v === 'number' && Number.isInteger(v) && Math.abs(v) < 1e15;
}

// str() of a raw JSON value (numbers are floats in Godot: "3.0").
function _floats(v) {
  if (typeof v === 'number') return gd.F(v);
  if (isA(v)) return v.map(_floats);
  if (isD(v)) { const o = {}; for (const k of Object.keys(v)) o[k] = _floats(v[k]); return o; }
  return v;
}
function _s(v) { return gd.str(_floats(v)); }

// dict.has(k)：这些字典的键都是字符串，Godot 里非字符串的 k（数字、null）不会命中；JS 的 hasOwnProperty 会把 1 当 "1"。
function _has(d, k) {
  return isS(k) && Object.prototype.hasOwnProperty.call(d, k);
}

// `for x in v`，v 没检查过类型时：数组逐项、字典逐键、字符串逐字、数字 0..n-1。
// TODO(翻译): Godot 对 null/bool 做 for 会报运行时错误并中止这个函数，这里只是当空的跳过。
function _iter(v) {
  if (isA(v)) return v;
  if (isD(v)) return Object.keys(v);
  if (isS(v)) return [...v];
  if (typeof v === 'number') { const r = []; for (let i = 0; i < v; i++) r.push(i); return r; }
  return [];
}

// Color.html_is_valid：可带 "#"，3、4、6 或 8 位十六进制。
function _html_is_valid(s) {
  let c = s;
  if (c.length === 0) return false;
  if (c[0] === "#") c = c.slice(1);
  if (![3, 4, 6, 8].includes(c.length)) return false;
  return /^[0-9a-fA-F]*$/.test(c);
}

// Rect2i(x, y, w, h)
function _rect(x, y, w, h) { return { x, y, w, h }; }
function _rect_intersects(a, b) {
  if (a.x >= b.x + b.w) return false;
  if (a.x + a.w <= b.x) return false;
  if (a.y >= b.y + b.h) return false;
  if (a.y + a.h <= b.y) return false;
  return true;
}
function _rect_encloses(a, b) {
  return b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;
}

export class PackValidator {
  static ACTION_KINDS = ["daily", "trouble", "flavor"];
  static GOAL_TYPES = ["mess_cleared", "cured", "married", "money_at_least", "objects_owned",
    "room_built", "level_reached", "collected"];

  // Required fields per file: name -> type (TYPE_*), TYPE_NIL meaning "any".
  static REQUIRED = {
    "pack.json": {"id": TYPE_STRING, "name": TYPE_STRING, "vital_need": TYPE_STRING},
    "needs.json": {"name": TYPE_STRING, "drain_per_hour": TYPE_NIL, "start": TYPE_NIL, "labels": TYPE_ARRAY},
    "actions.json": {"label": TYPE_STRING, "kind": TYPE_STRING, "duration_min": TYPE_NIL},
    "objects.json": {"name": TYPE_STRING, "category": TYPE_STRING, "price": TYPE_NIL, "w": TYPE_NIL, "h": TYPE_NIL},
    "rooms.json": {"name": TYPE_STRING, "w": TYPE_NIL, "h": TYPE_NIL, "built": TYPE_BOOL, "build_cost": TYPE_NIL},
    "livelihoods.json": {"name": TYPE_STRING, "levels": TYPE_ARRAY},
    "items.json": {"name": TYPE_STRING, "category": TYPE_STRING, "price": TYPE_NIL},
    "illnesses.json": {"name": TYPE_STRING, "weight": TYPE_NIL, "drain": TYPE_DICTIONARY, "symptom_action": TYPE_STRING},
    "messes.json": {"name": TYPE_STRING, "spawn_per_day": TYPE_NIL, "outdoor": TYPE_BOOL, "penalty": TYPE_DICTIONARY},
    "collectibles.json": {"name": TYPE_STRING, "value": TYPE_NIL, "weight": TYPE_NIL},
    "goals.json": {"text": TYPE_STRING, "reward": TYPE_NIL, "when": TYPE_DICTIONARY},
    "wishes.json": {"text": TYPE_STRING, "kind": TYPE_STRING, "ttl_hours": TYPE_NIL, "joy": TYPE_NIL},
    "dishes.json": {"name": TYPE_STRING, "portions": TYPE_NIL},
    "stories.json": {"title": TYPE_STRING, "unlock": TYPE_DICTIONARY, "fragments": TYPE_ARRAY, "finale": TYPE_DICTIONARY},
    "pets.json": {"name": TYPE_STRING},
    "festivals.json": {"name": TYPE_STRING},
    "letters.json": {"kind": TYPE_STRING, "text": TYPE_STRING},
    "services.json": {"name": TYPE_STRING, "kind": TYPE_STRING, "price": TYPE_NIL},
    "asks.json": {"text": TYPE_STRING, "kind": TYPE_STRING},
  };
  // Whole-number fields and their minimum (money, sizes and durations are never fractional or negative).
  static MIN_INT = {
    "actions.json": {"duration_min": 1},
    "objects.json": {"price": 0, "w": 1, "h": 1, "capacity": 1},
    "rooms.json": {"w": 1, "h": 1, "build_cost": 0},
    "items.json": {"price": 0},
    "collectibles.json": {"value": 0},
    "goals.json": {"reward": 0},
    "dishes.json": {"portions": 1, "max_out": 1},
    "pets.json": {"price": 0},
    "services.json": {"price": 0, "price_step": 0},
  };
  static LEVEL_FIELDS = ["name", "daily_income", "work_bonus_per_hour", "progress_to_next"];
  // The moods an action may require (see `MoodSystem`).
  static MOODS = ["sad", "depressed"];
  // Stage ids the kernel itself relies on (babies idle and never fall ill; adults and elders
  // earn and marry).
  static REQUIRED_STAGES = ["baby", "adult", "elder"];

  constructor() {
    this._errors = [];
    this._p = null;
  }

  static validate(pack) {
    const v = new PackValidator();
    v._p = pack;
    v._run();
    return v._errors;
  }

  _err(file, id, msg) {
    this._errors.push(`${file}: ${_s(id)}: ${msg}`);
  }

  _run() {
    this._check_required();
    this._check_pack_config();
    this._check_names();
    this._check_needs();
    this._check_actions();
    this._check_objects();
    this._check_rooms();
    this._check_livelihoods();
    this._check_items();
    this._check_illnesses();
    this._check_messes();
    this._check_goals();
    this._check_collectibles();
    this._check_wishes();
    this._check_asks();
    this._check_stories();
    this._check_mood_config();
    this._check_births();
    this._check_dishes();
    this._check_seasons();
    this._check_pets();
    this._check_festivals();
    this._check_festival_uses();
    this._check_letters();
    this._check_market();
    this._check_services();
  }

  _check_required() {
    // pack.json is not indexed, so check its raw dictionary directly.
    const pj = G(this._p.raw, "pack.json");
    if (isD(pj)) {
      this._check_fields("pack.json", _s(G(pj, "id", "pack")), pj);
      if (_s(G(pj, "id", "")) === "") {
        this._err("pack.json", "pack", "missing id");
      }
    }
    for (const files of [Pack.FILES, Pack.OPTIONAL_FILES]) {
      for (const key of Object.keys(files)) {
        const file = files[key];
        for (const e of Object.values(this._p[key])) {
          this._check_fields(file, e["id"], e);
        }
      }
    }
  }

  _check_int(file, eid, field, v, minimum) {
    if (!_is_int(v)) {
      this._err(file, eid, `field '${field}' must be a whole number`);
    } else if (v < minimum) {
      this._err(file, eid, `field '${field}' must be at least ${minimum}`);
    }
  }

  _check_fields(file, eid, e) {
    const mins = G(PackValidator.MIN_INT, file, {});
    for (const f of Object.keys(mins)) {
      if (gd.has(e, f) && this._is_num(e[f])) {
        this._check_int(file, eid, f, e[f], mins[f]);
      }
    }
    const req = G(PackValidator.REQUIRED, file, {});
    for (const f of Object.keys(req)) {
      if (!gd.has(e, f)) {
        this._err(file, eid, `missing field '${f}'`);
      } else if (req[f] !== TYPE_NIL && _typeof(e[f]) !== req[f]) {
        this._err(file, eid, `field '${f}' has the wrong type`);
      } else if (req[f] === TYPE_NIL && !this._is_num(e[f])) {
        this._err(file, eid, `field '${f}' must be a number`);
      }
    }
  }

  _check_pack_config() {
    const c = this._p.config;
    const vital = _s(G(c, "vital_need", ""));
    if (vital !== "" && !_has(this._p.needs, vital)) {
      this._err("pack.json", this._p.id, `vital_need '${vital}' is not a need`);
    }
    this._check_int("pack.json", this._p.id, "start_money", G(c, "start_money"), 0);
    const rf = G(c, "repeat_factor");
    if (!this._is_num(rf) || gd.float(rf) <= 0.0 || gd.float(rf) > 1.0) {
      this._err("pack.json", this._p.id, "repeat_factor must be a number above 0 and at most 1");
    }
    const ss = G(c, "step_seconds");
    if (!_is_int(ss) || ss <= 0 || 60 % ss !== 0) {
      this._err("pack.json", this._p.id, "step_seconds must be a whole number that divides 60 (1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30 or 60)");
    }
    const rm = G(c, "repeat_memory");
    if (!_is_int(rm) || rm < 1 || rm > 8) {
      this._err("pack.json", this._p.id, "repeat_memory must be a whole number from 1 to 8");
    }
    const cp = G(c, "choice_pool");
    if (!_is_int(cp) || cp < 1 || cp > 32) {
      this._err("pack.json", this._p.id, "choice_pool must be a whole number from 1 to 32");
    }
    const sp = G(c, "action_speed");
    if (!this._is_num(sp) || gd.float(sp) < 1.0) {
      this._err("pack.json", this._p.id, "action_speed must be a number of at least 1");
    }
    this._check_start_objects(c["start_objects"]);
    const pn = _s(G(c, "praise_need", ""));
    if (pn !== "" && !_has(this._p.needs, pn)) {
      this._err("pack.json", this._p.id, `praise_need '${pn}' is not a need`);
    }
    if (isD(c["work_needs_min"])) {
      for (const k of Object.keys(c["work_needs_min"])) {
        if (!_has(this._p.needs, k)) {
          this._err("pack.json", this._p.id, `work_needs_min key '${k}' is not a need`);
        }
      }
    } else {
      this._err("pack.json", this._p.id, "work_needs_min must be an object");
    }
    this._check_stages(c["stages"]);
    const cr = G(c, "clean_reward", {});
    if (!isD(cr) || (!gd.is_empty(cr) && !(_is_int(G(cr, "amount")) && cr["amount"] >= 0))) {
      this._err("pack.json", this._p.id, "clean_reward must be {} or {\"amount\": a whole number of at least 0}");
    }
    const ca = G(c, "carry", {});
    if (!(isD(ca) && this._is_num(G(ca, "cell_s")) && gd.float(ca["cell_s"]) >= 0.0
        && this._is_num(G(ca, "drop_s")) && gd.float(ca["drop_s"]) >= 0.0)) {
      this._err("pack.json", this._p.id, "carry must be {\"cell_s\": seconds of at least 0, \"drop_s\": seconds of at least 0}");
    }
  }

  // Each starting piece of furniture must be placeable on its own (known type and room, room
  // built, right indoor/outdoor kind, inside the room) and clear of the pieces before it.
  _check_start_objects(list) {
    if (!isA(list)) {
      this._err("pack.json", this._p.id, "start_objects must be an array");
      return;
    }
    const placed = [];
    for (let i = 0; i < list.length; i++) {
      const why = this._start_object_problem(list[i], placed);
      if (why !== "") {
        this._err("pack.json", this._p.id, `start_objects #${i}: ${why}`);
      } else {
        placed.push(list[i]);
      }
    }
  }

  _start_object_problem(e, placed) {
    if (!(isD(e) && isS(G(e, "type")) && isS(G(e, "room"))
        && _is_int(G(e, "x")) && _is_int(G(e, "y")))) {
      return "needs a string 'type' and 'room' and whole-number 'x' and 'y'";
    }
    const t = G(this._p.object_types, e["type"], {});
    if (gd.is_empty(t)) {
      return `'${e["type"]}' is not an object type`;
    }
    if (PackValidator._is_true(G(t, "fixed"))) {
      return `'${e["type"]}' is fixed; list it in a room's props instead`;
    }
    const r = G(this._p.rooms, e["room"], {});
    if (gd.is_empty(r)) {
      return `'${e["room"]}' is not a room`;
    }
    return this._place_problem(e, placed, true);
  }

  // Whether `e` ({type, room, x, y}, known type and room) fits its room clear of `placed`;
  // `must_be_built`: the room has to be built from the start.
  _place_problem(e, placed, must_be_built) {
    const t = this._p.object_types[e["type"]];
    const r = this._p.rooms[e["room"]];
    if (!(_is_int(G(t, "w")) && _is_int(G(t, "h")) && _is_int(G(r, "w")) && _is_int(G(r, "h")))) {
      return "";  // the size fields are reported on their own entries
    }
    if (must_be_built && G(r, "built") !== true) {
      return `room '${e["room"]}' is not built`;
    }
    if (gd.bool(G(t, "outdoor")) !== gd.bool(G(r, "outdoor"))) {
      return `'${e["type"]}' does not belong in room '${e["room"]}' (indoor/outdoor mismatch)`;
    }
    const x = e["x"];
    const y = e["y"];
    if (x < 0 || y < 0 || x + Math.trunc(t["w"]) > Math.trunc(r["w"]) || y + Math.trunc(t["h"]) > Math.trunc(r["h"])) {
      return `'${e["type"]}' at (${x}, ${y}) is outside room '${e["room"]}'`;
    }
    for (const o of placed) {
      if (o["room"] !== e["room"]) {
        continue;
      }
      const ot = this._p.object_types[o["type"]];
      if (!(_is_int(G(ot, "w")) && _is_int(G(ot, "h")))) {
        continue;
      }
      if (x < Math.trunc(o["x"]) + Math.trunc(ot["w"]) && Math.trunc(o["x"]) < x + Math.trunc(t["w"])
          && y < Math.trunc(o["y"]) + Math.trunc(ot["h"]) && Math.trunc(o["y"]) < y + Math.trunc(t["h"])) {
        return `'${e["type"]}' at (${x}, ${y}) overlaps '${o["type"]}'`;
      }
    }
    return "";
  }

  // `Pack` sorts stages by `from` on load, so this rejects two stages starting at one age.
  _check_stages(stages) {
    if (!isA(stages)) {
      this._err("pack.json", this._p.id, "stages must be an array");
      return;
    }
    const ids = [];
    let last = -Infinity;
    for (const s of stages) {
      if (!(isD(s) && isS(G(s, "id")) && this._is_num(G(s, "from")))) {
        this._err("pack.json", this._p.id, "each stage needs a string 'id' and a number 'from'");
        return;
      }
      if (ids.includes(s["id"])) {
        this._err("pack.json", this._p.id, `stage id '${s["id"]}' appears twice`);
      }
      ids.push(s["id"]);
      if (gd.float(s["from"]) <= last) {
        this._err("pack.json", this._p.id, `stage 'from' values must be strictly ascending (stage '${s["id"]}')`);
      }
      last = gd.float(s["from"]);
    }
    for (const id of PackValidator.REQUIRED_STAGES) {
      if (!ids.includes(id)) {
        this._err("pack.json", this._p.id, `stages must include '${id}'`);
      }
    }
  }

  _check_names() {
    if (!gd.has(this._p.raw, "names.json")) {
      return;
    }
    for (const f of ["family", "male", "female", "tags"]) {
      if (!isA(G(this._p.names, f))) {
        this._err("names.json", f, "missing or not an array");
      }
    }
  }

  _check_needs() {
    for (const n of Object.values(this._p.needs)) {
      const labels = G(n, "labels");
      if (!isA(labels)) {
        continue;
      }
      if (labels.length === 0) {
        this._err("needs.json", n["id"], "labels is empty");
        continue;
      }
      let ok = true;
      for (const l of labels) {
        if (!(isD(l) && _is_int(G(l, "below")) && gd.has(l, "text"))) {
          this._err("needs.json", n["id"], "each label needs integer 'below' and 'text'");
          ok = false;
          break;
        }
      }
      if (ok && labels[labels.length - 1]["below"] < 101) {
        this._err("needs.json", n["id"], "last label 'below' must be at least 101");
      }
      const we = n["when_empty"];
      if (!isD(we) || (!gd.is_empty(we) && (!_has(this._p.needs, G(we, "need", "")) || !gd.has(we, "per_hour")))) {
        this._err("needs.json", n["id"], "when_empty must be {need, per_hour} naming an existing need");
      }
      if (gd.has(n, "warn_below") && !this._is_num(n["warn_below"])) {
        this._err("needs.json", n["id"], "warn_below must be a number");
      }
      const xd = G(n, "extra_drain", []);
      if (!isA(xd) || !xd.every((r) => isD(r) && this._is_num(G(r, "per_hour")))) {
        this._err("needs.json", n["id"], "extra_drain must be a list of {per_hour, ...} rules");
      } else {
        for (const r of xd) {
          for (const aid of _iter(G(r, "actions", []))) {
            if (!_has(this._p.actions, aid)) {
              this._err("needs.json", n["id"], `extra_drain: action '${_s(aid)}' does not exist`);
            }
          }
        }
      }
      const lo = G(n, "low", {});
      if (!isD(lo) || (!gd.is_empty(lo) && !(this._is_num(G(lo, "below")) && isD(G(lo, "drain", {}))
          && this._is_num(G(lo, "illness_factor", 1.0)) && gd.float(G(lo, "illness_factor", 1.0)) >= 0.0))) {
        this._err("needs.json", n["id"], "low must be {} or {below, drain: {need: per hour}, illness_factor >= 0}");
      } else if (!gd.is_empty(lo)) {
        for (const k of _iter(G(lo, "drain", {}))) {
          if (!_has(this._p.needs, k)) {
            this._err("needs.json", n["id"], `low.drain key '${k}' is not a need`);
          }
        }
      }
    }
  }

  _check_actions() {
    const stock_names = {};
    for (const it of Object.values(this._p.items)) {
      if (isD(it["stock"])) {
        for (const k of Object.keys(it["stock"])) {
          stock_names[k] = true;
        }
      }
    }
    for (const a0 of Object.values(this._p.actions)) {
      if (isD(G(a0, "yields"))) {
        for (const k of Object.keys(a0["yields"])) {
          stock_names[k] = true;
        }
      }
    }
    for (const d0 of Object.values(this._p.dishes)) {
      if (isS(G(d0, "scraps")) && d0["scraps"] !== "") {
        stock_names[d0["scraps"]] = true;
      }
    }
    const stage_ids = [];
    if (isA(this._p.config["stages"])) {
      for (const s of this._p.config["stages"]) {
        if (isD(s)) {
          stage_ids.push(G(s, "id"));
        }
      }
    }
    for (const a of Object.values(this._p.actions)) {
      const id = a["id"];
      if (isS(G(a, "kind")) && !PackValidator.ACTION_KINDS.includes(a["kind"])) {
        this._err("actions.json", id, `kind '${a["kind"]}' must be daily, trouble or flavor`);
      }
      if (!isS(a["object"])) {
        this._err("actions.json", id, "object must be a string");
      } else if (a["object"] !== "" && !_has(this._p.object_types, a["object"])) {
        this._err("actions.json", id, `object '${a["object"]}' does not exist`);
      }
      if (isD(a["needs"])) {
        for (const k of Object.keys(a["needs"])) {
          if (!_has(this._p.needs, k)) {
            this._err("actions.json", id, `needs key '${k}' is not a need`);
          }
        }
      } else {
        this._err("actions.json", id, "needs must be an object");
      }
      if (isD(a["consumes"])) {
        for (const k of Object.keys(a["consumes"])) {
          if (!_has(stock_names, k)) {
            this._err("actions.json", id, `consumes '${k}' is not provided by any item's stock`);
          }
        }
      } else {
        this._err("actions.json", id, "consumes must be an object");
      }
      if (isA(a["stages"])) {
        for (const s of a["stages"]) {
          if (!gd.has(stage_ids, s)) {
            this._err("actions.json", id, `stage '${_s(s)}' is not defined in pack stages`);
          }
        }
      } else {
        this._err("actions.json", id, "stages must be an array");
      }
      if (!(isA(a["hours"]) && (a["hours"].length === 0 || a["hours"].length === 2))) {
        this._err("actions.json", id, "hours must be [] or [from, to]");
      }
      if (isD(a["work"]) && !gd.is_empty(a["work"])) {
        if (!_has(this._p.livelihoods, G(a["work"], "track", ""))) {
          this._err("actions.json", id, `work.track '${_s(G(a["work"], "track", ""))}' is not a livelihood`);
        }
        if (a["object"] === "" && (!isA(a["rooms"]) || gd.is_empty(a["rooms"]))
            && !(isD(G(a, "pet")) && !gd.is_empty(a["pet"])) && G(a, "treats", false) !== true) {
          this._err("actions.json", id, "a work action needs an object, rooms or a pet to look after");
        }
      } else if (!isD(a["work"])) {
        this._err("actions.json", id, "work must be an object");
      }
      if (isD(a["mess"]) && !gd.is_empty(a["mess"])) {
        if (!_has(this._p.mess_types, G(a["mess"], "type", ""))) {
          this._err("actions.json", id, `mess.type '${_s(G(a["mess"], "type", ""))}' is not a mess type`);
        }
      } else if (!isD(a["mess"])) {
        this._err("actions.json", id, "mess must be an object");
      }
      if (isS(a["cleans"])) {
        if (a["cleans"] !== "" && !_has(this._p.mess_types, a["cleans"])) {
          this._err("actions.json", id, `cleans '${a["cleans"]}' is not a mess type`);
        }
      } else {
        this._err("actions.json", id, "cleans must be a string");
      }
      if (!isB(a["slow"])) {
        this._err("actions.json", id, "slow must be true or false");
      }
      if (!isA(a["rooms"])) {
        this._err("actions.json", id, "rooms must be an array of room ids");
      } else {
        for (const r of a["rooms"]) {
          if (!(isS(r) && _has(this._p.rooms, r))) {
            this._err("actions.json", id, `rooms: '${_s(r)}' is not a room`);
          }
        }
        if (!gd.is_empty(a["rooms"]) && isS(a["object"]) && a["object"] !== "") {
          this._err("actions.json", id, "an action with an object may not also list rooms");
        }
      }
      this._check_requires(id, a["requires"]);
      const sf = G(a, "self_factor", 1.0);
      if (isD(sf)) {
        for (const k of Object.keys(sf)) {
          if (!_has(this._p.needs, k) || !this._is_num(sf[k]) || gd.float(sf[k]) < 0.0) {
            this._err("actions.json", id, `self_factor key '${k}' must be a need with a number of at least 0`);
          }
        }
      } else if (!this._is_num(sf) || gd.float(sf) < 0.0) {
        this._err("actions.json", id, "self_factor must be a number of at least 0 or {need: number}");
      }
      if (!isB(G(a, "player_only", false))) {
        this._err("actions.json", id, "player_only must be true or false");
      }
      this._check_tends(id, a);
      this._check_treats(id, a);
      this._check_pet_target("actions.json", id, G(a, "pet", {}));
      if (isD(G(a, "pet")) && !gd.is_empty(a["pet"])) {
        if ((isS(a["cleans"]) && a["cleans"] !== "") || a["picks"] === true
            || (isD(G(a, "tends")) && !gd.is_empty(a["tends"]))
            || (isA(G(a, "eats")) && !gd.is_empty(a["eats"]))) {
          this._err("actions.json", id, "an action that looks after a pet may not also clean, pick up, tend or eat");
        }
        if (((isS(a["object"]) && a["object"] !== "") || (isA(a["rooms"]) && !gd.is_empty(a["rooms"])))
            && !this._penned(a["pet"])) {
          this._err("actions.json", id, "an action that looks after a pet happens where the pet is: no object or rooms (only for livestock, which keep to their pen, or watching)");
        }
      }
      const ca = G(a, "counts_as", "");
      if (!(isS(ca) && (ca === "" || _has(this._p.livelihoods, ca)))) {
        this._err("actions.json", id, "counts_as must be a livelihood");
      }
      this._check_food(id, a);
      const cs = G(a, "completes_story", "");
      if (!isS(cs)) {
        this._err("actions.json", id, "completes_story must be a story id");
      } else if (cs !== "") {
        const st = G(this._p.stories, cs);
        if (!isD(st)) {
          this._err("actions.json", id, `completes_story '${cs}' is not a story`);
        } else if (!(isD(G(st, "finale")) && ["offering", "dig"].includes(_s(G(st["finale"], "kind", ""))))) {
          this._err("actions.json", id, `completes_story '${cs}' needs an offering or dig finale`);
        }
      }
    }
  }

  // `serves` (a dish id), `eats` (dish ids) and `yields` (stock name -> whole number added).
  _check_food(id, a) {
    const sv = G(a, "serves", "");
    if (!isS(sv)) {
      this._err("actions.json", id, "serves must be a dish id");
    } else if (sv !== "" && !_has(this._p.dishes, sv)) {
      this._err("actions.json", id, `serves '${sv}' is not a dish`);
    }
    const ea = G(a, "eats", []);
    if (!isA(ea)) {
      this._err("actions.json", id, "eats must be an array of dish ids");
    } else {
      for (const d of ea) {
        if (!(isS(d) && _has(this._p.dishes, d))) {
          this._err("actions.json", id, `eats: '${_s(d)}' is not a dish`);
        }
      }
      if (!(ea.length === 0)) {
        if ((isS(a["cleans"]) && a["cleans"] !== "") || a["picks"] === true
            || (isD(G(a, "tends")) && !gd.is_empty(a["tends"]))) {
          this._err("actions.json", id, "an action that eats a dish may not also clean, pick up or tend");
        }
        if ((isS(a["object"]) && a["object"] !== "") || (isA(a["rooms"]) && !gd.is_empty(a["rooms"]))) {
          this._err("actions.json", id, "an action that eats a dish happens where the dish is: no object or rooms");
        }
      }
    }
    const y = G(a, "yields", {});
    if (!isD(y)) {
      this._err("actions.json", id, "yields must be an object");
    } else {
      for (const k of Object.keys(y)) {
        if (!(_is_int(y[k]) && y[k] > 0)) {
          this._err("actions.json", id, `yields '${k}' must be a whole number above 0`);
        }
      }
    }
  }

  // The pack's `seasons` (see `WeatherSystem`), then what actions and messes say about them.
  // （config.seasons 载入时 _deep_ints 过。）
  _check_seasons() {
    let c = G(this._p.config, "seasons", {});
    const season_ids = [];
    const weather_ids = [];
    if (!isD(c)) {
      this._err("pack.json", this._p.id, "seasons must be an object");
      c = {};
    }
    if (!gd.is_empty(c)) {
      let ws = G(c, "weather");
      if (!(isA(ws) && !(ws.length === 0))) {
        this._err("pack.json", this._p.id, "seasons.weather must be a non-empty array");
        ws = [];
      }
      for (const w of _iter(ws)) {
        if (!(isD(w) && isS(G(w, "id")) && isS(G(w, "name")))) {
          this._err("pack.json", this._p.id, "seasons.weather: each needs an id and a name");
          continue;
        }
        weather_ids.push(w["id"]);
        const wid = `seasons.weather ${w["id"]}`;
        for (const f of ["outdoor", "outside"]) {
          if (gd.has(w, f) && !(this._is_num(w[f]) && gd.float(w[f]) >= 0.0)) {
            this._err("pack.json", this._p.id, `${wid}: ${f} must be a number of at least 0`);
          }
        }
        if (gd.has(w, "wet") && !isB(w["wet"])) {
          this._err("pack.json", this._p.id, `${wid}: wet must be true or false`);
        }
        this._check_rates(wid + ": boost", G(w, "boost", {}), false);
        this._check_rates(wid + ": messes", G(w, "messes", {}), true);
        const v = G(w, "view", {});
        if (!isD(v)) {
          this._err("pack.json", this._p.id, `${wid}: view must be an object`);
        } else if (!gd.is_empty(v)) {
          if (!["", "rain", "snow"].includes(gd.str(G(v, "kind", "")))) {
            this._err("pack.json", this._p.id, `${wid}: view.kind must be rain or snow`);
          }
          if (gd.has(v, "amount") && !(this._is_num(v["amount"]) && gd.float(v["amount"]) >= 0.0 && gd.float(v["amount"]) <= 1.0)) {
            this._err("pack.json", this._p.id, `${wid}: view.amount must be from 0 to 1`);
          }
          for (const f of ["color", "tint"]) {
            if (gd.has(v, f) && !PackValidator._color_ok(v[f])) {
              this._err("pack.json", this._p.id, `${wid}: view.${f} must be a colour like "#rrggbb"`);
            }
          }
        }
      }
      let list = G(c, "list");
      if (!(isA(list) && !(list.length === 0))) {
        this._err("pack.json", this._p.id, "seasons.list must be a non-empty array");
        list = [];
      }
      for (const se of _iter(list)) {
        if (!(isD(se) && isS(G(se, "id")) && isS(G(se, "name")))) {
          this._err("pack.json", this._p.id, "seasons.list: each needs an id and a name");
          continue;
        }
        season_ids.push(se["id"]);
        const sid = `seasons.list ${se["id"]}`;
        const wt = G(se, "weather");
        if (!(isD(wt) && !gd.is_empty(wt))) {
          this._err("pack.json", this._p.id, `${sid}: weather must be a non-empty object of weather id -> weight`);
        } else {
          for (const k of Object.keys(wt)) {
            if (!weather_ids.includes(k) || !(this._is_num(wt[k]) && gd.float(wt[k]) > 0.0)) {
              this._err("pack.json", this._p.id, `${sid}: weather '${k}' must be a weather id with a weight above 0`);
            }
          }
        }
        this._check_rates(sid + ": boost", G(se, "boost", {}), false);
        this._check_rates(sid + ": messes", G(se, "messes", {}), true);
        const y = G(se, "yields", {});
        if (!isD(y)) {
          this._err("pack.json", this._p.id, `${sid}: yields must be an object`);
        } else {
          for (const k of Object.keys(y)) {
            if (!(this._is_num(y[k]) && gd.float(y[k]) >= 0.0)) {
              this._err("pack.json", this._p.id, `${sid}: yields '${k}' must be a number of at least 0`);
            }
          }
        }
      }
      const cm = G(c, "change_min");
      if (!(_is_int(cm) && cm >= 1)) {
        this._err("pack.json", this._p.id, "seasons.change_min must be a whole number of at least 1");
      }
      const ps = G(c, "persist", 0.0);
      if (!(this._is_num(ps) && gd.float(ps) >= 0.0 && gd.float(ps) <= 1.0)) {
        this._err("pack.json", this._p.id, "seasons.persist must be from 0 to 1");
      }
      const dh = G(c, "dry_hours", 0.0);
      if (!(this._is_num(dh) && gd.float(dh) >= 0.0)) {
        this._err("pack.json", this._p.id, "seasons.dry_hours must be a number of at least 0");
      }
      this._check_rates("seasons: wet_messes", G(c, "wet_messes", {}), true);
    }
    for (const a of Object.values(this._p.actions)) {
      const id = a["id"];
      for (const pair of [["seasons", season_ids], ["weather", weather_ids]]) {
        const v = G(a, pair[0], []);
        if (!isA(v)) {
          this._err("actions.json", id, `${pair[0]} must be an array`);
          continue;
        }
        for (const x of v) {
          if (!gd.has(pair[1], x)) {
            this._err("actions.json", id, `${pair[0]}: '${_s(x)}' is not in the pack's seasons`);
          }
        }
      }
      if (!isB(G(a, "not_wet", false))) {
        this._err("actions.json", id, "not_wet must be true or false");
      }
    }
    for (const m of Object.values(this._p.mess_types)) {
      const v = G(m, "seasons", []);
      if (!isA(v)) {
        this._err("messes.json", m["id"], "seasons must be an array");
      } else {
        for (const x of v) {
          if (!gd.has(season_ids, x)) {
            this._err("messes.json", m["id"], `seasons: '${_s(x)}' is not in the pack's seasons`);
          }
        }
      }
      if (!["", "patch"].includes(_s(G(m, "look", "")))) {
        this._err("messes.json", m["id"], "look must be \"patch\" or left out");
      }
    }
  }

  // `rates`: an object of numbers of at least 0; with `messes` its keys must be mess types.
  _check_rates(where, rates, messes) {
    if (!isD(rates)) {
      this._err("pack.json", this._p.id, `${where} must be an object`);
      return;
    }
    for (const k of Object.keys(rates)) {
      if (!(this._is_num(rates[k]) && gd.float(rates[k]) >= 0.0)) {
        this._err("pack.json", this._p.id, `${where}: '${k}' must be a number of at least 0`);
      } else if (messes && !_has(this._p.mess_types, k)) {
        this._err("pack.json", this._p.id, `${where}: '${k}' is not a mess type`);
      }
    }
  }

  _check_dishes() {
    for (const d of Object.values(this._p.dishes)) {
      const id = d["id"];
      if (!isA(d["on"]) || gd.is_empty(d["on"])) {
        this._err("dishes.json", id, "on must be a non-empty array of object types");
      } else {
        for (const t of d["on"]) {
          if (!(isS(t) && _has(this._p.object_types, t))) {
            this._err("dishes.json", id, `on: '${_s(t)}' is not an object type`);
          }
        }
      }
      if (!isS(d["leaves"]) || (d["leaves"] !== "" && !_has(this._p.mess_types, d["leaves"]))) {
        this._err("dishes.json", id, `leaves '${_s(d["leaves"])}' is not a mess type`);
      }
      if (!this._is_num(d["ttl_hours"]) || gd.float(d["ttl_hours"]) < 0.0) {
        this._err("dishes.json", id, "ttl_hours must be a number of at least 0");
      }
      if (gd.has(d, "color") && !PackValidator._color_ok(d["color"])) {
        this._err("dishes.json", id, "color must be a colour like \"#rrggbb\"");
      }
    }
  }

  // `tends`: need id -> amount given to the baby the action is aimed at.
  _check_tends(id, a) {
    const t = G(a, "tends", {});
    if (!isD(t)) {
      this._err("actions.json", id, "tends must be an object");
      return;
    }
    if (gd.is_empty(t)) {
      return;
    }
    for (const n of Object.keys(t)) {
      if (!_has(this._p.needs, n) || !this._is_num(t[n])) {
        this._err("actions.json", id, `tends key '${n}' must be a need with a number`);
      }
    }
    if ((isS(a["cleans"]) && a["cleans"] !== "") || a["picks"] === true) {
      this._err("actions.json", id, "an action that tends a baby may not also clean or pick up");
    }
    if (isA(a["stages"]) && a["stages"].includes("baby")) {
      this._err("actions.json", id, "babies cannot tend babies");
    }
  }

  // A `pet` field (of an action or an item): {kinds: [pet kinds] ([]: any), needs: {pet need:
  // number}, cures: bool}.
  _check_pet_target(file, id, t) {
    if (!isD(t)) {
      this._err(file, id, "pet must be an object");
      return;
    }
    if (gd.is_empty(t)) {
      return;
    }
    const ids = this._pet_need_ids();
    const kinds = G(t, "kinds", []);
    if (!isA(kinds)) {
      this._err(file, id, "pet.kinds must be an array of pet kinds");
    } else {
      for (const k of kinds) {
        if (!(isS(k) && _has(this._p.pets, k))) {
          this._err(file, id, `pet.kinds: '${_s(k)}' is not a kind in pets.json`);
        }
      }
    }
    const needs = G(t, "needs", {});
    if (!isD(needs)) {
      this._err(file, id, "pet.needs must be an object");
    } else {
      for (const n of Object.keys(needs)) {
        if (!_has(ids, n) || !this._is_num(needs[n])) {
          this._err(file, id, `pet.needs key '${n}' must be a pet need with a number`);
        }
      }
    }
    if (!isB(G(t, "cures", false))) {
      this._err(file, id, "pet.cures must be true or false");
    }
    const watch = G(t, "watch", false);
    if (!isB(watch)) {
      this._err(file, id, "pet.watch must be true or false");
    } else if (watch) {
      if (file !== "actions.json" || !(isA(kinds) && !(kinds.length === 0))
          || !(isD(needs) && gd.is_empty(needs)) || gd.bool(G(t, "cures", false))) {
        this._err(file, id, "pet.watch needs kinds and gives no needs and no cure (an action only)");
      }
      return;
    }
    if ((isD(needs) && gd.is_empty(needs)) && !gd.bool(G(t, "cures", false))) {
      this._err(file, id, "pet must give the pet some need or cure it");
    }
  }

  // A `pet` target that may name an object or rooms: watching, or only livestock kinds (they
  // keep to their pen, so the carer goes to the trough or the pen).
  _penned(t) {
    if (_typeof(G(t, "watch", false)) === TYPE_BOOL && G(t, "watch", false)) {
      return true;
    }
    const kinds = G(t, "kinds", []);
    return isA(kinds) && !(kinds.length === 0) && kinds.every((k) =>
      _has(this._p.pets, k) && isD(G(this._p.pets[k], "livestock")) && !gd.is_empty(this._p.pets[k]["livestock"]));
  }

  // The ids of the pack's `pets.needs` (id -> true).
  _pet_need_ids() {
    const ids = {};
    const c = G(this._p.config, "pets", {});
    if (isD(c) && isA(G(c, "needs"))) {
      for (const n of c["needs"]) {
        if (isD(n) && isS(G(n, "id"))) {
          ids[n["id"]] = true;
        }
      }
    }
    return ids;
  }

  // The `pets` config and pets.json: both or neither; the needs and their roles; each kind's
  // numbers, places, own actions, wishes and perks.
  _check_pets() {
    const c = G(this._p.config, "pets", {});
    if (!isD(c)) {
      this._err("pack.json", this._p.id, "pets must be an object");
      return;
    }
    if (gd.is_empty(this._p.pets)) {
      if (!gd.is_empty(c)) {
        this._err("pack.json", this._p.id, "pets is set but there is no pets.json");
      }
      return;
    }
    if (gd.is_empty(c)) {
      this._err("pets.json", "*", "pets.json needs the pets settings in pack.json");
      return;
    }
    let needs = G(c, "needs");
    if (!(isA(needs) && !(needs.length === 0))) {
      this._err("pack.json", this._p.id, "pets.needs must be a non-empty array");
      needs = [];
    }
    for (const n of _iter(needs)) {
      if (!(isD(n) && isS(G(n, "id")) && isS(G(n, "name")))) {
        this._err("pack.json", this._p.id, "pets.needs: each needs an id and a name");
        continue;
      }
      if (gd.has(n, "start") && !(this._is_num(n["start"]) && gd.float(n["start"]) >= 0.0 && gd.float(n["start"]) <= 100.0)) {
        this._err("pack.json", this._p.id, `pets.needs ${n["id"]}: start must be from 0 to 100`);
      }
      const labels = G(n, "labels", []);
      if (!isA(labels) || !labels.every((l) => isD(l) && this._is_num(G(l, "below")) && isS(G(l, "text")))) {
        this._err("pack.json", this._p.id, `pets.needs ${n["id"]}: labels need a number 'below' and a 'text'`);
      } else if (!(labels.length === 0) && gd.float(labels[labels.length - 1]["below"]) < 101.0) {
        this._err("pack.json", this._p.id, `pets.needs ${n["id"]}: the last label 'below' must be at least 101`);
      }
    }
    const ids = this._pet_need_ids();
    for (const r of ["food_need", "love_need", "clean_need", "health_need"]) {
      const v = G(c, r, "");
      if (!(isS(v) && (v === "" || _has(ids, v)))) {
        this._err("pack.json", this._p.id, `pets.${r} must be one of pets.needs`);
      }
    }
    for (const f of ["max", "content_above", "run_below", "run_after_hours", "come_back_after_hours", "gone_after_hours",
      "come_back_at", "stray_ttl_hours", "illness_chance_per_day", "dirty_below", "dirty_illness_factor",
      "sick_drain_per_hour", "heal_per_hour", "wish_miss", "cure_gain", "age_rate", "care_below"]) {
      if (gd.has(c, f) && !(this._is_num(c[f]) && gd.float(c[f]) >= 0.0)) {
        this._err("pack.json", this._p.id, `pets.${f} must be a number of at least 0`);
      }
    }
    for (const f of ["stray_chance_per_hour", "come_back_chance_per_hour", "wish_chance_per_hour"]) {
      if (gd.has(c, f) && !(this._is_num(c[f]) && gd.float(c[f]) >= 0.0 && gd.float(c[f]) <= 1.0)) {
        this._err("pack.json", this._p.id, `pets.${f} must be from 0 to 1`);
      }
    }
    for (const f of ["action_speed", "offline_action_speed", "effect_speed"]) {
      if (gd.has(c, f) && !(this._is_num(c[f]) && gd.float(c[f]) >= 1.0)) {
        this._err("pack.json", this._p.id, `pets.${f} must be a number of at least 1`);
      }
    }
    this._check_livestock_config(c);
    for (const g of ["cheer", "grief"]) {
      const e = G(c, g, {});
      if (!isD(e)) {
        this._err("pack.json", this._p.id, `pets.${g} must be an object`);
      } else if (!gd.is_empty(e) && !_has(this._p.needs, _s(G(e, "need", "")))) {
        this._err("pack.json", this._p.id, `pets.${g}.need must be a need`);
      }
    }
    const seen = {};
    for (const k of Object.values(this._p.pets)) {
      const id = k["id"];
      for (const f of ["lifespan", "age", "stray_age"]) {
        const r = G(k, f, [1, 2]);
        if (!(isA(r) && r.length === 2 && this._is_num(r[0]) && this._is_num(r[1]) && gd.float(r[0]) >= 0.0 && gd.float(r[0]) <= gd.float(r[1]))) {
          this._err("pets.json", id, `${f} must be [from, to] in years`);
        }
      }
      if (!(isA(k["names"]) && k["names"].every((s) => isS(s)))) {
        this._err("pets.json", id, "names must be an array of names");
      }
      if (!isD(k["drains"]) || !Object.keys(k["drains"]).every((n) => _has(ids, n) && this._is_num(k["drains"][n]))) {
        this._err("pets.json", id, "drains must map pet needs to numbers per hour");
      }
      if (!(isA(k["home"]) && k["home"].every((r) => isS(r) && _has(this._p.rooms, r)))) {
        this._err("pets.json", id, "home must be an array of rooms");
      }
      const perch = k["perch"];
      if (!(isS(perch) && (perch === "" || _has(this._p.object_types, perch)))) {
        this._err("pets.json", id, `perch '${_s(perch)}' is not an object type`);
      }
      if (!(isS(k["idle"]) && ["", "wag", "flick", "bob", "peck", "root"].includes(k["idle"]))) {
        this._err("pets.json", id, "idle must be one of wag, flick, bob, peck, root");
      }
      this._check_livestock(id, k);
      if (!this._is_num(k["size"]) || gd.float(k["size"]) <= 0.0) {
        this._err("pets.json", id, "size must be a number above 0");
      }
      if (gd.has(k, "color") && !PackValidator._color_ok(k["color"])) {
        this._err("pets.json", id, "color must be a colour like \"#rrggbb\"");
      }
      const perks = k["perks"];
      if (!isD(perks)) {
        this._err("pets.json", id, "perks must be an object");
      } else {
        if (gd.has(perks, "guard") && !(this._is_num(perks["guard"]) && gd.float(perks["guard"]) >= 1.0)) {
          this._err("pets.json", id, "perks.guard must be a number of at least 1");
        }
        if (gd.has(perks, "save") && !(isD(perks["save"]) && Object.values(perks["save"]).every((v) => this._is_num(v) && gd.float(v) >= 0.0 && gd.float(v) <= 1.0))) {
          this._err("pets.json", id, "perks.save must map stock names to shares from 0 to 1");
        }
      }
      if (!isA(k["actions"]) || k["actions"].length === 0) {
        this._err("pets.json", id, "actions must be a non-empty array");
      } else {
        for (const a of k["actions"]) {
          this._check_pet_action(id, k, a, ids, seen);
        }
      }
      const acts = {};
      if (isA(k["actions"])) {
        for (const a of k["actions"]) {
          if (isD(a)) {
            acts[_s(G(a, "id", ""))] = true;
          }
        }
      }
      if (!isA(k["wishes"])) {
        this._err("pets.json", id, "wishes must be an array");
        continue;
      }
      for (const w of k["wishes"]) {
        if (!(isD(w) && isS(G(w, "id")) && isS(G(w, "text")))) {
          this._err("pets.json", id, "wishes: each needs an id and a text");
          continue;
        }
        const wid = `wish ${w["id"]}`;
        const item = _s(G(w, "item", ""));
        const wa = G(w, "actions", []);
        if (item !== "" && !_has(this._p.items, item)) {
          this._err("pets.json", id, `${wid}: item '${item}' is not an item`);
        }
        if (!isA(wa) || !wa.every((x) => _has(acts, x) || (_has(this._p.actions, x) && isD(G(this._p.actions[x], "pet")) && !gd.is_empty(this._p.actions[x]["pet"])))) {
          this._err("pets.json", id, `${wid}: actions must be this kind's actions or actions that look after pets`);
        } else if (item === "" && wa.length === 0) {
          this._err("pets.json", id, `${wid}: needs an item or actions that grant it`);
        }
        for (const f of ["ttl_hours", "joy"]) {
          if (gd.has(w, f) && !(this._is_num(w[f]) && gd.float(w[f]) >= 0.0)) {
            this._err("pets.json", id, `${wid}: ${f} must be a number of at least 0`);
          }
        }
        const below = G(w, "below", {});
        if (!(isD(below) && Object.keys(below).every((n) => _has(ids, n) && this._is_num(below[n])))) {
          this._err("pets.json", id, `${wid}: below must map pet needs to numbers`);
        }
      }
    }
  }

  _check_pet_action(kind, k, a, ids, seen) {
    if (!(isD(a) && isS(G(a, "id")) && isS(G(a, "label")))) {
      this._err("pets.json", kind, "actions: each needs an id and a label");
      return;
    }
    const aid = `${kind} ${a["id"]}`;
    if (_has(seen, a["id"]) || _has(this._p.actions, a["id"])) {
      this._err("pets.json", aid, "action id is used twice");
    }
    seen[a["id"]] = true;
    if (!(_is_int(a["duration_min"]) && a["duration_min"] >= 1)) {
      this._err("pets.json", aid, "duration_min must be a whole number of at least 1");
    }
    if (!(this._is_num(a["base"]) && gd.float(a["base"]) >= 0.0)) {
      this._err("pets.json", aid, "base must be a number of at least 0");
    }
    if (!(isS(a["object"]) && (a["object"] === "" || _has(this._p.object_types, a["object"])))) {
      this._err("pets.json", aid, `object '${_s(a["object"])}' is not an object type`);
    }
    if (!(isA(a["rooms"]) && a["rooms"].every((r) => isS(r) && _has(this._p.rooms, r)))) {
      this._err("pets.json", aid, "rooms must be an array of rooms");
    } else if (!gd.is_empty(a["rooms"]) && isS(a["object"]) && a["object"] !== "") {
      this._err("pets.json", aid, "an action with an object may not also list rooms");
    }
    if (!(isA(a["hours"]) && (a["hours"].length === 0 || a["hours"].length === 2))) {
      this._err("pets.json", aid, "hours must be [] or [from, to]");
    }
    if (!isA(a["weather"])) {
      this._err("pets.json", aid, "weather must be an array");
    }
    for (const f of ["wet", "sick"]) {
      if (!isB(a[f])) {
        this._err("pets.json", aid, `${f} must be true or false`);
      }
    }
    const st = this._p.config["stages"];
    const who_ok = isS(a["follows"]) && (["", "anyone"].includes(a["follows"]) || (a["follows"] === "who" && isS(a["on"]) && a["on"] !== ""));
    if (!(who_ok || (isS(a["follows"]) && isA(st) && st.some((s) => isD(s) && G(s, "id") === a["follows"])))) {
      this._err("pets.json", aid, "follows must be a stage id, \"anyone\" or (with on) \"who\"");
    }
    if (!(isS(a["on"]) && ["", "back", "dragged"].includes(a["on"]))) {
      this._err("pets.json", aid, "on must be \"back\" or \"dragged\"");
    }
    if (!(this._is_num(a["chance"]) && gd.float(a["chance"]) >= 0.0 && gd.float(a["chance"]) <= 1.0)) {
      this._err("pets.json", aid, "chance must be from 0 to 1");
    }
    if (!(_is_int(a["trot"]) && a["trot"] >= 0)) {
      this._err("pets.json", aid, "trot must be a whole number of at least 0");
    }
    if (!(isS(a["pace"]) && ["", "trot", "slink", "dash", "leap", "hop", "flap", "peck", "root"].includes(a["pace"]))) {
      this._err("pets.json", aid, "pace must be one of trot, slink, dash, leap, hop, flap, peck, root");
    }
    if (!isB(a["rest"])) {
      this._err("pets.json", aid, "rest must be true or false");
    }
    if (!isB(a["brood"])) {
      this._err("pets.json", aid, "brood must be true or false");
    } else if (a["brood"] && !(isD(k["livestock"]) && isD(G(k["livestock"], "young")))) {
      this._err("pets.json", aid, "brood is for a livestock kind that has young");
    }
    if (!(isS(a["scraps"]) && (a["scraps"] === "" || _has(this._p.mess_types, a["scraps"])))) {
      this._err("pets.json", aid, "scraps must be a mess type");
    }
    if (!(isD(a["needs"]) && Object.keys(a["needs"]).every((n) => _has(ids, n) && this._is_num(a["needs"][n])))) {
      this._err("pets.json", aid, "needs must map pet needs to numbers");
    }
    if (!(this._is_num(a["every_hours"]) && gd.float(a["every_hours"]) >= 0.0)) {
      this._err("pets.json", aid, "every_hours must be a number of at least 0");
    }
    if (!(isD(a["above"]) && Object.keys(a["above"]).every((n) => _has(ids, n) && this._is_num(a["above"][n])))) {
      this._err("pets.json", aid, "above must map pet needs to numbers");
    }
    if (!isD(a["mess"]) || (!gd.is_empty(a["mess"]) && !_has(this._p.mess_types, _s(G(a["mess"], "type", ""))))) {
      this._err("pets.json", aid, "mess.type must be a mess type");
    }
  }

  _check_requires(id, r) {
    if (!isD(r)) {
      this._err("actions.json", id, "requires must be an object");
      return;
    }
    for (const k of Object.keys(r)) {
      switch (k) {
        case "sick":
          if (!isB(r[k])) {
            this._err("actions.json", id, "requires.sick must be true or false");
          }
          break;
        case "pregnant":
          if (!isB(r[k])) {
            this._err("actions.json", id, "requires.pregnant must be true or false");
          }
          break;
        case "illness":
          if (!_has(this._p.illnesses, r[k])) {
            this._err("actions.json", id, `requires.illness '${_s(r[k])}' is not an illness`);
          }
          break;
        case "mood":
          if (!gd.has(PackValidator.MOODS, r[k])) {
            this._err("actions.json", id, `requires.mood must be one of ${PackValidator.MOODS.join(", ")}`);
          }
          break;
        case "need_below":
          if (isD(r[k])) {
            for (const n of Object.keys(r[k])) {
              if (!_has(this._p.needs, n)) {
                this._err("actions.json", id, `requires.need_below key '${n}' is not a need`);
              }
            }
          } else {
            this._err("actions.json", id, "requires.need_below must be an object");
          }
          break;
        default:
          this._err("actions.json", id, `unknown requires key '${k}'`);
      }
    }
  }

  _check_rooms() {
    let has_indoor_built = false;
    for (const r of Object.values(this._p.rooms)) {
      if (G(r, "built") === true && r["outdoor"] !== true) {
        has_indoor_built = true;
      }
    }
    if (!has_indoor_built) {
      this._err("rooms.json", "*", "needs at least one built indoor room");
    }
    this._check_room_positions();
    for (const id of Object.keys(this._p.rooms)) {
      this._check_props(id);
      const r = this._p.rooms[id];
      if (!isB(r["outside"])) {
        this._err("rooms.json", id, "outside must be true or false");
      } else if (r["outside"] && !(r["outdoor"] === true && G(r, "built") === true)) {
        // A place beyond the house (a riverbank, a grove) is open ground that is always there.
        this._err("rooms.json", id, "an outside place must be outdoor and built");
      } else if (r["outside"] && isA(r["props"]) && !gd.is_empty(r["props"])) {
        this._err("rooms.json", id, "an outside place has no furniture (props)");
      }
    }
    this._check_site();
  }

  static _is_true(v) {
    return isB(v) && v;
  }

  _check_objects() {
    for (const t of Object.values(this._p.object_types)) {
      if (!isB(t["fixed"])) {
        this._err("objects.json", t["id"], "fixed must be true or false");
      }
    }
  }

  // A room's fixed furniture: like start_objects, but every piece is a `fixed` type and sits
  // in this room, clear of the other props and of the start_objects placed in the room.
  _check_props(room) {
    const list = this._p.rooms[room]["props"];
    if (!isA(list)) {
      this._err("rooms.json", room, "props must be an array");
      return;
    }
    const placed = [];
    const starts = this._p.config["start_objects"];
    if (isA(starts)) {
      for (const so of starts) {
        if (isD(so) && G(so, "room") === room && _has(this._p.object_types, G(so, "type"))
            && _is_int(G(so, "x")) && _is_int(G(so, "y"))) {
          placed.push(so);
        }
      }
    }
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      let why = "";
      if (!(isD(e) && isS(G(e, "type")) && _is_int(G(e, "x")) && _is_int(G(e, "y")))) {
        why = "needs a string 'type' and whole-number 'x' and 'y'";
      } else if (!_has(this._p.object_types, e["type"])) {
        why = `'${e["type"]}' is not an object type`;
      } else if (!PackValidator._is_true(G(this._p.object_types[e["type"]], "fixed"))) {
        why = `'${e["type"]}' is not a fixed object type`;
      } else {
        const as_start = {"type": e["type"], "room": room, "x": e["x"], "y": e["y"]};
        why = this._place_problem(as_start, placed, false);
        if (why === "") {
          placed.push(as_start);
        }
      }
      if (why !== "") {
        this._err("rooms.json", room, `props #${i}: ${why}`);
      }
    }
  }

  // Rooms may carry `x`/`y` (whole cells, top-left corner on a shared grid): all rooms or
  // none, and positioned rooms must not overlap.
  _check_room_positions() {
    let with_ = 0;
    for (const r of Object.values(this._p.rooms)) {
      if (gd.has(r, "x") && gd.has(r, "y")) {
        with_ += 1;
      } else if (gd.has(r, "x") || gd.has(r, "y")) {
        with_ = -1;
        break;
      }
    }
    if (with_ === 0) {
      return;
    }
    if (with_ !== gd.size(this._p.rooms)) {
      this._err("rooms.json", "*", "every room needs a position ('x' and 'y') or none may have one");
      return;
    }
    const placed = [];
    for (const id of Object.keys(this._p.rooms)) {
      const r = this._p.rooms[id];
      let ok = true;
      for (const f of ["x", "y"]) {
        if (!(_is_int(r[f]) && r[f] >= 0)) {
          this._err("rooms.json", id, `field '${f}' must be a whole number of at least 0`);
          ok = false;
        }
      }
      if (!(ok && _is_int(G(r, "w")) && _is_int(G(r, "h")))) {
        continue;
      }
      const rect = _rect(r["x"], r["y"], r["w"], r["h"]);
      for (const other of placed) {
        if (_rect_intersects(rect, other[1])) {
          this._err("rooms.json", id, `overlaps room '${other[0]}'`);
        }
      }
      placed.push([id, rect]);
    }
  }

  // The optional ground plan in pack.json `site` (read only by the view):
  // - `w`, `h`: map size in cells; every room must have a position and lie inside it.
  // - `ground`, `compound.ground`: colours ("#rrggbb").
  // - `compound`: {x, y, w, h} in cells, inside the map: a wall round it.
  // - `doors`, `fences`: lists of {x, y, along, len}: `along` "x" is a stretch of the
  //   east-west line y from cell x, "y" a stretch of the north-south line x from cell y.
  //   A door opens a wall (or fence) there; a fence is a low wall of its own, and with a
  //   `room` it stands only while that room is built.
  // - `decor`: list of {shape "rect" | "ellipse", x, y, w, h (cells, may be fractional),
  //   color, solid (blocks walking), passable (lifts `solid` under it)}.
  // （config.site 载入时 _deep_ints 过，str() 用 gd.str。）
  _check_site() {
    const site = G(this._p.config, "site");
    if (!isD(site)) {
      this._err("pack.json", "site", "must be an object");
      return;
    }
    if (gd.is_empty(site)) {
      return;
    }
    let size = _rect(0, 0, 0, 0);
    if (!(_is_int(G(site, "w")) && _is_int(G(site, "h")) && site["w"] >= 1 && site["h"] >= 1)) {
      this._err("pack.json", "site", "needs whole-number 'w' and 'h' of at least 1");
      return;
    }
    size = _rect(0, 0, site["w"], site["h"]);
    for (const id of Object.keys(this._p.rooms)) {
      const r = this._p.rooms[id];
      if (!(_is_int(G(r, "x")) && _is_int(G(r, "y")) && _is_int(G(r, "w")) && _is_int(G(r, "h")))) {
        this._err("pack.json", "site", `room '${id}' needs a position`);
      } else if (!_rect_encloses(size, _rect(r["x"], r["y"], r["w"], r["h"]))) {
        this._err("pack.json", "site", `room '${id}' lies outside the map`);
      }
    }
    for (const key of ["ground"]) {
      if (gd.has(site, key) && !PackValidator._color_ok(site[key])) {
        this._err("pack.json", "site", `'${key}' must be a colour like #c4d696`);
      }
    }
    if (gd.has(site, "compound")) {
      const c = site["compound"];
      if (!(isD(c) && _is_int(G(c, "x")) && _is_int(G(c, "y")) && _is_int(G(c, "w"))
          && _is_int(G(c, "h")) && c["w"] >= 1 && c["h"] >= 1 && _rect_encloses(size, _rect(c["x"], c["y"], c["w"], c["h"])))) {
        this._err("pack.json", "site", "compound needs whole-number x, y, w, h inside the map");
      } else if (gd.has(c, "ground") && !PackValidator._color_ok(c["ground"])) {
        this._err("pack.json", "site", "compound ground must be a colour like #c4d696");
      }
    }
    for (const key of ["doors", "fences"]) {
      const list = G(site, key, []);
      if (!isA(list)) {
        this._err("pack.json", "site", `${key} must be an array`);
        continue;
      }
      for (let i = 0; i < list.length; i++) {
        const d = list[i];
        if (!(isD(d) && PackValidator._site_int(d, "x", size.w) && PackValidator._site_int(d, "y", size.h)
            && ["x", "y"].includes(G(d, "along")) && _is_int(G(d, "len")) && d["len"] >= 1)) {
          this._err("pack.json", "site", `${key} #${i} needs whole-number x, y, len and along "x" or "y" inside the map`);
        } else if (gd.has(d, "room") && !_has(this._p.rooms, gd.str(d["room"]))) {
          this._err("pack.json", "site", `${key} #${i}: room '${gd.str(d["room"])}' is not a room`);
        }
      }
    }
    const decor = G(site, "decor", []);
    if (!isA(decor)) {
      this._err("pack.json", "site", "decor must be an array");
      return;
    }
    for (let i = 0; i < decor.length; i++) {
      const d = decor[i];
      let ok = isD(d) && ["rect", "ellipse"].includes(G(d, "shape")) && PackValidator._color_ok(G(d, "color"));
      if (ok) {
        for (const f of ["x", "y", "w", "h"]) {
          ok = ok && this._is_num(G(d, f));
        }
      }
      if (ok) {
        for (const f of ["solid", "passable"]) {
          ok = ok && (!gd.has(d, f) || isB(d[f]));
        }
      }
      if (!ok) {
        this._err("pack.json", "site", `decor #${i} needs shape "rect" or "ellipse", numbers x, y, w, h and a colour`);
      }
    }
  }

  static _site_int(d, key, limit) {
    const v = G(d, key);
    return _is_int(v) && v >= 0 && v <= limit;
  }

  static _color_ok(v) {
    return isS(v) && v.startsWith("#") && _html_is_valid(v);
  }

  _check_livelihoods() {
    for (const l of Object.values(this._p.livelihoods)) {
      const levels = G(l, "levels");
      if (!isA(levels)) {
        continue;
      }
      if (levels.length === 0) {
        this._err("livelihoods.json", l["id"], "levels is empty");
        continue;
      }
      for (const lv of levels) {
        if (!isD(lv) || PackValidator.LEVEL_FIELDS.some((f) => !gd.has(lv, f))) {
          this._err("livelihoods.json", l["id"], `each level needs ${PackValidator.LEVEL_FIELDS.join(", ")}`);
          break;
        }
        for (const f of ["daily_income", "progress_to_next"]) {
          if (this._is_num(lv[f])) {
            this._check_int("livelihoods.json", l["id"], f, lv[f], 0);
          } else {
            this._err("livelihoods.json", l["id"], `level field '${f}' must be a number`);
          }
        }
      }
      if (isD(levels[levels.length - 1]) && !gd.eq(G(levels[levels.length - 1], "progress_to_next", 0), 0)) {
        this._err("livelihoods.json", l["id"], "last level progress_to_next must be 0");
      }
      this._check_affinity(l);
    }
  }

  // Optional `affinity`: an array of action ids and/or tags some action carries.
  _check_affinity(l) {
    if (!gd.has(l, "affinity")) {
      return;
    }
    if (!isA(l["affinity"])) {
      this._err("livelihoods.json", l["id"], "affinity must be an array of action ids or tags");
      return;
    }
    const tags = {};
    for (const a of Object.values(this._p.actions)) {
      if (isA(G(a, "tags"))) {
        for (const t of a["tags"]) {
          // TODO(翻译): Godot 字典的键保留类型（数字标签 1.0 和 "1" 是两个键），JS 都变成字符串。
          tags[t] = true;
        }
      }
    }
    for (const entry of l["affinity"]) {
      if (!(isS(entry) && (_has(this._p.actions, entry) || _has(tags, entry)))) {
        this._err("livelihoods.json", l["id"], `affinity: '${_s(entry)}' is neither an action id nor an action tag`);
      }
    }
  }

  _check_items() {
    for (const it of Object.values(this._p.items)) {
      if (isS(it["cures"]) && it["cures"] !== "" && !_has(this._p.illnesses, it["cures"])) {
        this._err("items.json", it["id"], `cures '${it["cures"]}' is not an illness`);
      }
      if (isD(it["needs"])) {
        for (const k of Object.keys(it["needs"])) {
          if (!_has(this._p.needs, k)) {
            this._err("items.json", it["id"], `needs key '${k}' is not a need`);
          }
        }
      }
      const wk = G(it, "work", {});
      if (!(isD(wk) && (gd.is_empty(wk) || (_has(this._p.livelihoods, G(wk, "track", "")) && this._is_num(G(wk, "minutes")))))) {
        this._err("items.json", it["id"], "work needs a livelihood track and minutes");
      }
      const ch = G(it, "childhood", {});
      if (!isD(ch) || !Object.keys(ch).every((a) => _has(this._p.actions, a) && this._is_num(ch[a]))) {
        this._err("items.json", it["id"], "childhood must map action ids to counts");
      }
      this._check_pet_target("items.json", it["id"], G(it, "pet", {}));
    }
  }

  // `treats` (see `IllnessSystem`): true for an action done at the bedside of a sick member
  // of the family, who is cured when it ends; it aims at nothing else and happens where the
  // patient is.
  _check_treats(id, a) {
    const t = G(a, "treats", false);
    if (!isB(t)) {
      this._err("actions.json", id, "treats must be true or false");
      return;
    }
    if (!t) {
      return;
    }
    if ((isS(a["cleans"]) && a["cleans"] !== "") || a["picks"] === true
        || (isD(G(a, "tends")) && !gd.is_empty(a["tends"]))
        || (isA(G(a, "eats")) && !gd.is_empty(a["eats"]))
        || (isD(G(a, "pet")) && !gd.is_empty(a["pet"]))) {
      this._err("actions.json", id, "an action that treats may not also clean, pick up, tend, eat or look after a pet");
    }
    if ((isS(a["object"]) && a["object"] !== "") || (isA(a["rooms"]) && !gd.is_empty(a["rooms"]))) {
      this._err("actions.json", id, "an action that treats happens where the patient is: no object or rooms");
    }
  }

  _check_illnesses() {
    for (const i of Object.values(this._p.illnesses)) {
      const id = i["id"];
      if (!isS(G(i, "diagnosis", ""))) {
        this._err("illnesses.json", id, "diagnosis must be a string");
      }
      if (isD(G(i, "drain"))) {
        for (const k of Object.keys(i["drain"])) {
          if (!_has(this._p.needs, k)) {
            this._err("illnesses.json", id, `drain key '${k}' is not a need`);
          }
        }
      }
      const sa = G(i, "symptom_action");
      if (!isS(sa)) {
        continue;
      }
      if (!_has(this._p.actions, sa)) {
        this._err("illnesses.json", id, `symptom_action '${sa}' does not exist`);
      } else {
        const req = this._p.actions[sa]["requires"];
        if (!(isD(req) && G(req, "illness") === id)) {
          this._err("illnesses.json", id, `symptom_action '${sa}' must have requires.illness '${id}'`);
        }
        // The symptom is started without resolving an object (see IllnessSystem.show_symptom).
        if (_s(this._p.actions[sa]["object"]) !== "") {
          this._err("illnesses.json", id, `symptom_action '${sa}' must not need an object`);
        }
      }
    }
  }

  _check_messes() {
    for (const m of Object.values(this._p.mess_types)) {
      if (isD(G(m, "penalty"))) {
        for (const k of Object.keys(m["penalty"])) {
          if (!_has(this._p.needs, k)) {
            this._err("messes.json", m["id"], `penalty key '${k}' is not a need`);
          }
        }
      }
      if (gd.has(m, "color") && !PackValidator._color_ok(m["color"])) {
        this._err("messes.json", m["id"], "color must be a colour like \"#rrggbb\"");
      }
      const sc = G(m, "scrap", {});
      if (!isD(sc) || (!gd.is_empty(sc) && !(this._is_num(G(sc, "value")) && gd.float(sc["value"]) >= 0.0
          && this._is_num(G(sc, "chance", 1.0))))) {
        this._err("messes.json", m["id"], "scrap must be {} or {value: whole number, chance}");
      }
      this._check_stow("messes.json", m);
    }
  }

  _check_goals() {
    for (const g of Object.values(this._p.goals)) {
      const w = G(g, "when");
      if (!isD(w)) {
        continue;
      }
      const t = G(w, "type");
      if (!gd.has(PackValidator.GOAL_TYPES, t)) {
        this._err("goals.json", g["id"], `when.type '${_s(t)}' is not a known goal type`);
      } else if (t === "room_built" && !_has(this._p.rooms, G(w, "room", ""))) {
        this._err("goals.json", g["id"], `when.room '${_s(G(w, "room", ""))}' is not a room`);
      } else {
        const param = G({"money_at_least": "amount", "objects_owned": "count", "level_reached": "level", "collected": "count"}, t, "");
        if (param !== "" && !gd.has(w, param)) {
          this._err("goals.json", g["id"], `when.${param} is required for ${t}`);
        }
      }
    }
  }

  _rooms_list(file, id, field, v) {
    if (!isA(v)) {
      this._err(file, id, `${field} must be an array of room ids`);
      return;
    }
    for (const r of v) {
      if (!(isS(r) && _has(this._p.rooms, r))) {
        this._err(file, id, `${field}: '${_s(r)}' is not a room`);
      }
    }
  }

  // `v is int or v is float`
  _is_num(v) {
    return typeof v === 'number';
  }

  // `stow` (optional): the object type it is carried to (see `CarrySystem`).
  _check_stow(file, e) {
    const s = G(e, "stow", "");
    if (!(isS(s) && (s === "" || _has(this._p.object_types, s)))) {
      this._err(file, _s(e["id"]), `stow '${_s(s)}' is not an object type`);
    }
  }

  _check_collectibles() {
    for (const c of Object.values(this._p.collectibles)) {
      this._rooms_list("collectibles.json", c["id"], "rooms", c["rooms"]);
      if (!isB(c["keepsake"])) {
        this._err("collectibles.json", c["id"], "keepsake must be true or false");
      }
      this._check_stow("collectibles.json", c);
      const st = G(c, "stock", "");
      if (!isS(st)) {
        this._err("collectibles.json", c["id"], "stock must be a stock id (a string)");
      }
    }
    if (!isB(G(this._p.config, "collect_keep"))) {
      this._err("pack.json", this._p.id, "collect_keep must be true or false");
    }
  }

  _check_wishes() {
    const stage_ids = [];
    if (isA(this._p.config["stages"])) {
      for (const s of this._p.config["stages"]) {
        if (isD(s)) {
          stage_ids.push(G(s, "id"));
        }
      }
    }
    for (const w of Object.values(this._p.wishes)) {
      const id = w["id"];
      const kind = G(w, "kind");
      if (isS(kind) && !gd.has(WishSystem.KINDS, kind)) {
        this._err("wishes.json", id, `kind '${kind}' must be one of ${WishSystem.KINDS.join(", ")}`);
      }
      if (this._is_num(G(w, "ttl_hours")) && gd.float(w["ttl_hours"]) <= 0.0) {
        this._err("wishes.json", id, "ttl_hours must be above 0");
      }
      if (!this._is_num(w["weight"]) || gd.float(w["weight"]) <= 0.0) {
        this._err("wishes.json", id, "weight must be a number above 0");
      }
      if (!(isA(w["likes"]) && w["likes"].every((t) => isS(t)))) {
        this._err("wishes.json", id, "likes must be an array of tags");
      }
      if (isA(w["stages"])) {
        for (const s of w["stages"]) {
          if (!gd.has(stage_ids, s)) {
            this._err("wishes.json", id, `stage '${_s(s)}' is not defined in pack stages`);
          }
        }
      } else {
        this._err("wishes.json", id, "stages must be an array");
      }
      switch (kind) {
        case "item":
          if (!_has(this._p.items, G(w, "item", ""))) {
            this._err("wishes.json", id, `item '${_s(G(w, "item", ""))}' is not an item`);
          }
          break;
        case "object":
          if (!_has(this._p.object_types, G(w, "object", ""))) {
            this._err("wishes.json", id, `object '${_s(G(w, "object", ""))}' is not an object type`);
          }
          break;
        case "room":
          if (!_has(this._p.rooms, G(w, "room", ""))) {
            this._err("wishes.json", id, `room '${_s(G(w, "room", ""))}' is not a room`);
          }
          break;
        case "pet":
          if (!_has(this._p.pets, G(w, "pet", ""))) {
            this._err("wishes.json", id, `pet '${_s(G(w, "pet", ""))}' is not a kind in pets.json`);
          }
          break;
        case "need":
          if (!_has(this._p.needs, G(w, "need", ""))) {
            this._err("wishes.json", id, `need '${_s(G(w, "need", ""))}' is not a need`);
          }
          if (!(this._is_num(G(w, "below")) && this._is_num(G(w, "above")) && gd.float(w["below"]) <= gd.float(w["above"]))) {
            this._err("wishes.json", id, "a need wish needs numbers below <= above");
          }
          break;
      }
    }
  }

  // asks.json (see `AskSystem`) and the pack's ask numbers.
  _check_asks() {
    const c = this._p.config;
    for (const k of ["ask_check_s", "ask_wait_s", "ask_self_s"]) {
      if (!(_is_int(G(c, k)) && Math.trunc(c[k]) >= 1)) {
        this._err("pack.json", this._p.id, `${k} must be a whole number of seconds of at least 1`);
      }
    }
    for (const k of ["ask_gap_s", "ask_again_s"]) {
      if (!(_is_int(G(c, k)) && Math.trunc(c[k]) >= 0)) {
        this._err("pack.json", this._p.id, `${k} must be a whole number of seconds of at least 0`);
      }
    }
    for (const k of ["ask_chance_per_hour", "ask_ignored", "ask_self_factor"]) {
      if (!this._is_num(G(c, k)) || gd.float(c[k]) < 0.0) {
        this._err("pack.json", this._p.id, `${k} must be a number of at least 0`);
      }
    }
    const stage_ids = [];
    if (isA(c["stages"])) {
      for (const s of c["stages"]) {
        if (isD(s)) {
          stage_ids.push(G(s, "id"));
        }
      }
    }
    for (const e of Object.values(this._p.asks)) {
      const id = e["id"];
      const kind = G(e, "kind");
      if (isS(kind) && !gd.has(AskSystem.KINDS, kind)) {
        this._err("asks.json", id, `kind '${kind}' must be one of ${AskSystem.KINDS.join(", ")}`);
      }
      if (!this._is_num(e["weight"]) || gd.float(e["weight"]) <= 0.0) {
        this._err("asks.json", id, "weight must be a number above 0");
      }
      for (const f of ["joy", "ignored"]) {
        if (gd.has(e, f) && !(this._is_num(e[f]) && gd.float(e[f]) >= 0.0)) {
          this._err("asks.json", id, `${f} must be a number of at least 0`);
        }
      }
      if (gd.has(e, "wait_s") && !(this._is_num(e["wait_s"]) && gd.float(e["wait_s"]) >= 1.0)) {
        this._err("asks.json", id, "wait_s must be a number of seconds of at least 1");
      }
      if (!isS(e["icon"])) {
        this._err("asks.json", id, "icon must be a string");
      }
      if (!(isA(e["likes"]) && e["likes"].every((t) => isS(t)))) {
        this._err("asks.json", id, "likes must be an array of tags");
      }
      if (isA(e["stages"])) {
        for (const s of e["stages"]) {
          if (!gd.has(stage_ids, s)) {
            this._err("asks.json", id, `stage '${_s(s)}' is not defined in pack stages`);
          }
        }
      } else {
        this._err("asks.json", id, "stages must be an array");
      }
      switch (kind) {
        case "need":
          if (!_has(this._p.needs, G(e, "need", ""))) {
            this._err("asks.json", id, `need '${_s(G(e, "need", ""))}' is not a need`);
          }
          if (!this._is_num(G(e, "below")) || (gd.has(e, "above") && !(this._is_num(e["above"]) && gd.float(e["above"]) >= gd.float(e["below"])))) {
            this._err("asks.json", id, "a need ask needs a number below (and above, if given, at least below)");
          }
          break;
        case "item":
          if (!(isA(e["items"]) && !(e["items"].length === 0) && e["items"].every((i) => _has(this._p.items, i)))) {
            this._err("asks.json", id, "an item ask needs items: a non-empty array of item ids");
          }
          break;
        case "do":
          if (!(isA(e["actions"]) && !(e["actions"].length === 0) && e["actions"].every((a) => _has(this._p.actions, a)))) {
            this._err("asks.json", id, "a do ask needs actions: a non-empty array of action ids");
          }
          break;
      }
    }
  }

  _check_stories() {
    const ids = {};
    for (const c of Object.keys(this._p.collectibles)) {
      ids[c] = true;
    }
    for (const st of Object.values(this._p.stories)) {
      const id = st["id"];
      const u = G(st, "unlock");
      if (isD(u)) {
        const t = G(u, "type");
        if (!gd.has(StorySystem.UNLOCKS, t)) {
          this._err("stories.json", id, `unlock.type '${_s(t)}' must be one of ${StorySystem.UNLOCKS.join(", ")}`);
        } else if (t === "room_built" && !_has(this._p.rooms, G(u, "room", ""))) {
          this._err("stories.json", id, `unlock.room '${_s(G(u, "room", ""))}' is not a room`);
        } else if (t === "generation_at_least" && !(_is_int(G(u, "generation")) || (typeof G(u, "generation") === 'number' && u["generation"] === Math.floor(u["generation"])))) {
          this._err("stories.json", id, "unlock.generation must be a whole number");
        } else if (t === "random" && !(this._is_num(G(u, "chance_per_day")) && gd.float(u["chance_per_day"]) > 0.0)) {
          this._err("stories.json", id, "unlock.chance_per_day must be a number above 0");
        }
      }
      if (gd.has(st, "rooms")) {
        this._rooms_list("stories.json", id, "rooms", st["rooms"]);
      }
      if (gd.has(st, "hours") && !this._hours_ok(st["hours"])) {
        this._err("stories.json", id, "hours must be [from, to]");
      }
      const frags = G(st, "fragments");
      if (isA(frags)) {
        if (frags.length === 0) {
          this._err("stories.json", id, "fragments must not be empty");
        }
        for (const f of frags) {
          if (!(isD(f) && isS(G(f, "id")) && isS(G(f, "name")) && isS(G(f, "text")))) {
            this._err("stories.json", id, "every fragment needs a string id, name and text");
            continue;
          }
          if (_has(ids, f["id"])) {
            this._err("stories.json", id, `fragment id '${f["id"]}' is used twice (fragments and collectibles share ids)`);
          }
          ids[f["id"]] = true;
          if (gd.has(f, "rooms")) {
            this._rooms_list("stories.json", id, `fragment ${f["id"]} rooms`, f["rooms"]);
          }
          if (gd.has(f, "hours") && !this._hours_ok(f["hours"])) {
            this._err("stories.json", id, `fragment ${f["id"]} hours must be [from, to]`);
          }
        }
      }
      if (gd.has(st, "midpoint") && !isS(st["midpoint"])) {
        this._err("stories.json", id, "midpoint must be a text");
      }
      if (gd.has(st, "mark")) {
        this._check_mark(id, "mark", st["mark"]);
      }
      const fin = G(st, "finale");
      if (isD(fin)) {
        this._check_finale(id, fin);
      }
    }
  }

  _hours_ok(h) {
    return isA(h) && h.length === 2 && this._is_num(h[0]) && this._is_num(h[1]);
  }

  // A cell inside a room: {room, x, y}.
  _check_mark(id, what, m) {
    if (!(isD(m) && _has(this._p.rooms, G(m, "room", "")))) {
      this._err("stories.json", id, `${what} needs a room`);
      return;
    }
    const r = this._p.rooms[m["room"]];
    for (const k of ["x", "y"]) {
      if (!(this._is_num(G(m, k)) && gd.float(m[k]) === Math.floor(gd.float(m[k])) && m[k] >= 0)) {
        this._err("stories.json", id, `${what}.${k} must be a whole number of at least 0`);
        return;
      }
    }
    if (!(this._is_num(G(r, "w")) && this._is_num(G(r, "h")) && m["x"] < r["w"] && m["y"] < r["h"])) {
      this._err("stories.json", id, `${what} lies outside its room`);
    }
    if (gd.has(m, "hours") && !this._hours_ok(m["hours"])) {
      this._err("stories.json", id, `${what}.hours must be [from, to]`);
    }
  }

  _check_finale(id, fin) {
    const kind = G(fin, "kind");
    if (!gd.has(StorySystem.FINALES, kind)) {
      this._err("stories.json", id, `finale.kind '${_s(kind)}' must be one of ${StorySystem.FINALES.join(", ")}`);
      return;
    }
    // 原文优先级：(has and not whole) or money < 0
    if ((gd.has(fin, "money") && !(_is_int(fin["money"]) || (typeof fin["money"] === 'number' && fin["money"] === Math.floor(fin["money"])))) || gd.float(G(fin, "money", 0)) < 0.0) {
      this._err("stories.json", id, "finale.money must be a whole number of at least 0");
    }
    switch (kind) {
      case "visitor_gift": {
        const o = G(fin, "object", "");
        if (o !== "") {
          if (!_has(this._p.object_types, o)) {
            this._err("stories.json", id, `finale.object '${_s(o)}' is not an object type`);
          } else if (!gd.bool(G(this._p.object_types[o], "keepsake", false))) {
            this._err("stories.json", id, `finale.object '${_s(o)}' must be a keepsake`);
          }
        }
        if (gd.has(fin, "room") && !_has(this._p.rooms, fin["room"])) {
          this._err("stories.json", id, `finale.room '${_s(fin["room"])}' is not a room`);
        }
        break;
      }
      case "offering":
      case "dig": {
        const act = StorySystem.finale_action(this._p, id);
        if (act === "") {
          this._err("stories.json", id, "no action completes_story this story");
        } else if (kind === "offering" && _s(this._p.actions[act]["object"]) === "") {
          this._err("stories.json", id, "the offering action needs an object");
        } else if (kind === "dig" && _s(this._p.actions[act]["object"]) !== "") {
          this._err("stories.json", id, "the dig action must not need an object");
        }
        if (kind === "dig") {
          this._check_mark(id, "finale", fin);
        }
        break;
      }
      case "scene": {
        const k = G(fin, "keepsake", "");
        if (k !== "" && !(_has(this._p.collectibles, k) && isB(G(this._p.collectibles[k], "keepsake", false)) && this._p.collectibles[k]["keepsake"])) {
          this._err("stories.json", id, `finale.keepsake '${_s(k)}' must be a collectible marked keepsake`);
        }
        break;
      }
    }
    const b = G(fin, "blessing", {});
    if (!(isD(b) && (!gd.has(b, "illness_factor") || (this._is_num(b["illness_factor"]) && b["illness_factor"] >= 0)))) {
      this._err("stories.json", id, "finale.blessing.illness_factor must be a number of at least 0");
    }
  }

  _check_mood_config() {
    const c = this._p.config;
    for (const k of ["wish_chance_per_hour", "wish_miss_penalty", "wish_thanks_min", "mood_low_below",
      "mood_sad_after_hours", "mood_depressed_after_hours", "mood_recover_above",
      "mood_recover_hours", "mood_sad_recover_hours", "mood_depressed_factor",
      "mood_care_hours", "mood_neglect_per_hour", "mood_neglect_floor",
      "story_interval_min", "story_ttl_min"]) {
      if (!this._is_num(G(c, k)) || gd.float(c[k]) < 0.0) {
        this._err("pack.json", this._p.id, `${k} must be a number of at least 0`);
      }
    }
    for (const k of ["story_interval_min", "story_ttl_min"]) {
      if (this._is_num(G(c, k)) && gd.float(c[k]) <= 0.0) {
        this._err("pack.json", this._p.id, `${k} must be above 0`);
      }
    }
    for (const k of ["wish_check_min", "need_wish_check_min"]) {
      const v = G(c, k);
      if (!(this._is_num(v) && gd.float(v) === Math.floor(gd.float(v)) && Math.trunc(v) >= 1 && (60 % Math.trunc(v) === 0 || Math.trunc(v) % 60 === 0))) {
        this._err("pack.json", this._p.id, `${k} must be a whole number of minutes that divides 60, or whole hours`);
      }
    }
    const fe = G(c, "feelings");
    if (!isA(fe) || !fe.every((r) => isD(r) && isS(G(r, "text")))) {
      this._err("pack.json", this._p.id, "feelings must be a list of rules, each with a text");
    }
    const sh = G(c, "share");
    if (!isD(sh) || (!gd.is_empty(sh) && !(this._is_num(G(sh, "every")) && gd.float(sh["every"]) >= 1.0))) {
      this._err("pack.json", this._p.id, "share must be {} or {every: whole coins >= 1, gap_min, level, money_text, level_text}");
    }
    const d = G(c, "mood_depressed_drain");
    if (!isD(d)) {
      this._err("pack.json", this._p.id, "mood_depressed_drain must be an object");
    } else {
      for (const k of Object.keys(d)) {
        if (!_has(this._p.needs, k) || !this._is_num(d[k])) {
          this._err("pack.json", this._p.id, `mood_depressed_drain key '${k}' must be a need with a number`);
        }
      }
    }
  }

  // The optional `births` object (see `BirthSystem`).
  _check_births() {
    const b = G(this._p.config, "births");
    if (!isD(b)) {
      this._err("pack.json", this._p.id, "births must be an object");
      return;
    }
    if (gd.is_empty(b)) {
      return;
    }
    const fa = G(b, "fertile_age", BirthSystem.DEFAULT_FERTILE);
    if (!(isA(fa) && fa.length === 2 && this._is_num(fa[0]) && this._is_num(fa[1]) && gd.float(fa[0]) >= 0.0 && gd.float(fa[0]) < gd.float(fa[1]))) {
      this._err("pack.json", this._p.id, "births.fertile_age must be [from, to] with 0 <= from < to");
    }
    const c = G(b, "chance_per_day", 0.0);
    if (!(this._is_num(c) && gd.float(c) >= 0.0 && gd.float(c) <= 1.0)) {
      this._err("pack.json", this._p.id, "births.chance_per_day must be a number from 0 to 1");
    }
    const py = G(b, "pregnancy_years", 0.75);
    if (!(this._is_num(py) && gd.float(py) > 0.0)) {
      this._err("pack.json", this._p.id, "births.pregnancy_years must be a number above 0");
    }
    const beds = G(b, "beds", []);
    if (!(isA(beds) && !(beds.length === 0))) {
      this._err("pack.json", this._p.id, "births.beds must list at least one object type");
    } else {
      for (const t of beds) {
        if (!(isS(t) && _has(this._p.object_types, t))) {
          this._err("pack.json", this._p.id, `births.beds: '${_s(t)}' is not an object type`);
        }
      }
    }
    if (!["father", "mother"].includes(_s(G(b, "surname_from", "father")))) {
      this._err("pack.json", this._p.id, "births.surname_from must be father or mother");
    }
    if (!isS(G(b, "avoid_tag", ""))) {
      this._err("pack.json", this._p.id, "births.avoid_tag must be a string");
    }
    const d = G(b, "drain", {});
    if (!isD(d)) {
      this._err("pack.json", this._p.id, "births.drain must be an object");
    } else {
      for (const k of Object.keys(d)) {
        if (!_has(this._p.needs, k) || !this._is_num(d[k])) {
          this._err("pack.json", this._p.id, `births.drain key '${k}' must be a need with a number`);
        }
      }
    }
    if (!isB(G(b, "guardian", false))) {
      this._err("pack.json", this._p.id, "births.guardian must be true or false");
    }
    for (const k of Object.keys(b)) {
      if (!["fertile_age", "chance_per_day", "pregnancy_years", "beds", "surname_from", "avoid_tag", "drain", "guardian"].includes(k)) {
        this._err("pack.json", this._p.id, `unknown births key '${k}'`);
      }
    }
  }

  // festivals.json: each either on real dates (`dates` of "YYYY-MM-DD", `days` a whole number
  // of at least 1) or at a stretch of a season of the pack (0 <= from < to <= 1); no two
  // overlapping either way; with a boost of numbers, a wish chance between 0 and 1 and text
  // strings.
  _check_festivals() {
    if (gd.is_empty(this._p.festivals)) {
      return;
    }
    const c = G(this._p.config, "seasons", {});
    const season_ids = [];
    if (isD(c) && isA(G(c, "list"))) {
      for (const s of c["list"]) {
        if (isD(s)) {
          // config.seasons 载入时 _deep_ints 过，str() 照 gd.str。
          season_ids.push(gd.str(G(s, "id", "")));
        }
      }
    }
    const spans = {};  // season -> [[from, to, id], ...]
    const dated_spans = [];  // [[local start s, local end s, id], ...]
    for (const f of Object.values(this._p.festivals)) {
      const id = f["id"];
      if (gd.has(f, "dates")) {
        if (!(isA(f["dates"]) && !(f["dates"].length === 0))) {
          this._err("festivals.json", id, "dates must be a non-empty array of \"YYYY-MM-DD\"");
          continue;
        }
        const days = G(f, "days", 1);
        if (!(this._is_num(days) && gd.float(days) >= 1.0 && gd.float(days) === Math.floor(gd.float(days)))) {
          this._err("festivals.json", id, "days must be a whole number of at least 1");
          continue;
        }
        for (const d of f["dates"]) {
          const st = isS(d) ? FestivalSystem.date_start(_s(d)) : -1;
          if (st < 0) {
            this._err("festivals.json", id, `'${_s(d)}' is not a date (YYYY-MM-DD)`);
            continue;
          }
          const en = st + Math.trunc(days) * 86400;
          for (const other of dated_spans) {
            if (st < Math.trunc(other[1]) && Math.trunc(other[0]) < en) {
              this._err("festivals.json", id, `${_s(d)} overlaps ${other[2]}`);
            }
          }
          dated_spans.push([st, en, id]);
        }
      } else {
        if (season_ids.length === 0) {
          this._err("festivals.json", id, "a festival without dates needs seasons in pack.json");
          continue;
        }
        if (!(isS(G(f, "season")) && season_ids.includes(f["season"]))) {
          this._err("festivals.json", id, `season '${_s(G(f, "season", ""))}' is not a season`);
          continue;
        }
        if (!(this._is_num(G(f, "from")) && this._is_num(G(f, "to")) && gd.float(f["from"]) >= 0.0
            && gd.float(f["from"]) < gd.float(f["to"]) && gd.float(f["to"]) <= 1.0)) {
          this._err("festivals.json", id, "needs 0 <= from < to <= 1");
          continue;
        }
        for (const other of G(spans, f["season"], [])) {
          if (gd.float(f["from"]) < gd.float(other[1]) && gd.float(other[0]) < gd.float(f["to"])) {
            this._err("festivals.json", id, `overlaps ${other[2]}`);
          }
        }
        if (!gd.has(spans, f["season"])) {
          spans[f["season"]] = [];
        }
        spans[f["season"]].push([f["from"], f["to"], id]);
      }
      this._check_rates(`festivals.json ${id}: boost`, f["boost"], false);
      if (!(this._is_num(f["wish_chance"]) && gd.float(f["wish_chance"]) >= 0.0 && gd.float(f["wish_chance"]) <= 1.0)) {
        this._err("festivals.json", id, "wish_chance must be a number from 0 to 1");
      }
      for (const k of ["banner", "start_text", "end_text"]) {
        if (!isS(f[k])) {
          this._err("festivals.json", id, `${k} must be a string`);
        }
      }
    }
  }

  // `festivals` of actions and items name festivals; an action's `outing` and `mourns`, and a
  // wish's `festival` and (kind "do") `actions`, are well-formed.
  _check_festival_uses() {
    for (const a of Object.values(this._p.actions)) {
      const id = a["id"];
      this._festival_list("actions.json", id, G(a, "festivals", []));
      if (!isB(G(a, "mourns", false))) {
        this._err("actions.json", id, "mourns must be true or false");
      }
      const o = G(a, "outing", {});
      if (!isD(o)) {
        this._err("actions.json", id, "outing must be an object");
      } else if (!gd.is_empty(o)) {
        // 原文优先级：(object is String and object != "") or not (rooms 非空)
        if ((isS(a["object"]) && a["object"] !== "") || !(isA(a["rooms"]) && !gd.is_empty(a["rooms"]))) {
          this._err("actions.json", id, "an outing leaves from rooms (no object)");
        }
        if (!(isD(a["work"]) && gd.is_empty(a["work"]))) {
          this._err("actions.json", id, "an outing is not work");
        }
        let rs = G(o, "returns", []);
        if (!(isA(rs) && !(rs.length === 0))) {
          this._err("actions.json", id, "outing.returns must be a non-empty array");
          rs = [];
        }
        for (const r of _iter(rs)) {
          if (!(isD(r) && isS(G(r, "text")) && r["text"] !== "")) {
            this._err("actions.json", id, "outing.returns: each needs a text");
            continue;
          }
          const item = _s(G(r, "item", ""));
          if (item !== "" && !(_has(this._p.items, item) && gd.is_empty(this._p.items[item]["stock"]))) {
            this._err("actions.json", id, `outing.returns: '${item}' is not an item without stock`);
          }
        }
      }
    }
    for (const it of Object.values(this._p.items)) {
      this._festival_list("items.json", it["id"], G(it, "festivals", []));
    }
    for (const w of Object.values(this._p.wishes)) {
      const id = w["id"];
      const fest = G(w, "festival", "");
      if (!(isS(fest) && (fest === "" || _has(this._p.festivals, fest)))) {
        this._err("wishes.json", id, `festival '${_s(fest)}' is not a festival`);
      }
      if (_s(G(w, "kind", "")) === "do") {
        const acts = G(w, "actions", []);
        if (!(isA(acts) && !(acts.length === 0) && acts.every((x) => isS(x) && _has(this._p.actions, x)))) {
          this._err("wishes.json", id, "a do wish needs actions: a non-empty array of action ids");
        }
      }
    }
  }

  _festival_list(file, id, v) {
    if (!(isA(v) && v.every((x) => isS(x) && _has(this._p.festivals, x)))) {
      this._err(file, id, "festivals must be an array of festival ids");
    }
  }

  // The `letters` settings and letters.json: both or neither; the hands; each template's kind,
  // hands, facts, choices and (for a story letter) the story and the moment it is for.
  _check_letters() {
    const c = G(this._p.config, "letters", {});
    if (!isD(c)) {
      this._err("pack.json", this._p.id, "letters must be an object");
      return;
    }
    if (gd.is_empty(this._p.letters)) {
      if (!gd.is_empty(c)) {
        this._err("pack.json", this._p.id, "letters is set but there is no letters.json");
      }
      return;
    }
    if (gd.is_empty(c)) {
      this._err("letters.json", "*", "letters.json needs the letters settings in pack.json");
      return;
    }
    for (const f of ["min_gap_min", "unread_max", "keep", "offline_max", "kin_chance_per_day"]) {
      if (gd.has(c, f) && !(this._is_num(c[f]) && c[f] >= 0)) {
        this._err("pack.json", this._p.id, `letters.${f} must be a number of at least 0`);
      }
    }
    const chance = G(c, "chance", {});
    if (!isD(chance)) {
      this._err("pack.json", this._p.id, "letters.chance must be an object");
    } else {
      for (const k of Object.keys(chance)) {
        if (!gd.has(LetterSystem.MINOR, k)) {
          this._err("pack.json", this._p.id, `letters.chance: '${k}' is not a minor kind`);
        } else if (!(this._is_num(chance[k]) && chance[k] >= 0 && chance[k] <= 1)) {
          this._err("pack.json", this._p.id, `letters.chance.${k} must be from 0 to 1`);
        }
      }
    }
    let hands = G(c, "hands", []);
    const hand_ids = {};
    if (!(isA(hands) && !(hands.length === 0))) {
      this._err("pack.json", this._p.id, "letters.hands must be a non-empty array");
      hands = [];
    }
    for (const h of _iter(hands)) {
      if (!(isD(h) && _s(G(h, "id", "")) !== "" && isS(G(h, "sign", "")))) {
        this._err("pack.json", this._p.id, "letters.hands: each needs an id and a sign");
        continue;
      }
      hand_ids[_s(h["id"])] = true;
      for (const f of ["stages", "tracks", "likes"]) {
        if (!isA(G(h, f, []))) {
          this._err("pack.json", this._p.id, `letters.hands ${_s(h["id"])}: ${f} must be an array`);
        }
      }
      for (const t of _iter(G(h, "tracks", []))) {
        if (!_has(this._p.livelihoods, _s(t))) {
          this._err("pack.json", this._p.id, `letters.hands ${_s(h["id"])}: '${_s(t)}' is not a livelihood`);
        }
      }
    }
    for (const id of Object.keys(this._p.letters)) {
      const t = this._p.letters[id];
      const kind = _s(t["kind"]);
      if (!gd.has(LetterSystem.KINDS, kind)) {
        this._err("letters.json", id, `kind '${kind}' is not a letter kind`);
      }
      if (!(isA(t["hand"]) && t["hand"].every((h) => _has(hand_ids, _s(h))))) {
        this._err("letters.json", id, "hand must be an array of the settings' hands");
      }
      if (!isD(t["if"])) {
        this._err("letters.json", id, "if must be an object");
      }
      if (!this._is_num(t["weight"]) || gd.float(t["weight"]) < 0.0) {
        this._err("letters.json", id, "weight must be a number of at least 0");
      }
      if (["proposal", "kin", "story"].includes(kind) && _s(t["from"]) === "") {
        this._err("letters.json", id, "a letter from outside needs a 'from'");
      }
      if (kind === "story") {
        if (!_has(this._p.stories, _s(t["story"]))) {
          this._err("letters.json", id, `story '${_s(t["story"])}' is not in stories.json`);
        }
        if (!LetterSystem.STORY_ON.includes(_s(t["on"]))) {
          this._err("letters.json", id, `on must be one of ${gd.str(LetterSystem.STORY_ON)}`);
        }
      }
      if (!isA(t["choices"])) {
        this._err("letters.json", id, "choices must be an array");
        continue;
      }
      for (const ch of t["choices"]) {
        if (!(isD(ch) && isS(G(ch, "label")) && isD(G(ch, "effect")))) {
          this._err("letters.json", id, "choices: each needs a label and an effect");
        } else if (!LetterSystem.EFFECTS.includes(_s(G(ch["effect"], "type", "")))) {
          this._err("letters.json", id, `effect type '${_s(G(ch["effect"], "type", ""))}' is unknown`);
        }
      }
    }
  }

  _num_at_least(v, minimum) {
    return this._is_num(v) && gd.float(v) >= minimum;
  }

  // pack.json `market` (see `MarketSystem`) and every entry's `market` section.
  // （config.market 载入时 _deep_ints 过。）
  _check_market() {
    const m = G(this._p.config, "market", {});
    if (!isD(m)) {
      this._err("pack.json", this._p.id, "market must be an object");
      return;
    }
    const ids = {};
    if (!gd.is_empty(m)) {
      const secs = G(m, "sections");
      if (!(isA(secs) && !(secs.length === 0))) {
        this._err("pack.json", this._p.id, "market.sections must be a non-empty list");
        return;
      }
      for (const s of secs) {
        if (!(isD(s) && isS(G(s, "id")) && isS(G(s, "name")) && gd.str(s["id"]) !== "")) {
          this._err("pack.json", this._p.id, "market.sections: each needs an id and a name");
        } else if (_has(ids, s["id"])) {
          this._err("pack.json", this._p.id, `market.sections: duplicate id '${s["id"]}'`);
        } else {
          ids[s["id"]] = true;
        }
      }
      const d = G(m, "default", {});
      if (!isD(d)) {
        this._err("pack.json", this._p.id, "market.default must be an object");
      } else {
        for (const k of Object.keys(d)) {
          if (!MarketSystem.KINDS.includes(k)) {
            this._err("pack.json", this._p.id, `market.default: '${k}' is not a kind of goods`);
          } else if (!_has(ids, d[k])) {
            this._err("pack.json", this._p.id, `market.default.${k}: '${gd.str(d[k])}' is not a section`);
          }
        }
      }
      if (gd.has(m, "secondhand")) {
        this._check_secondhand(m["secondhand"], ids);
      }
    }
    for (const pair of [["items.json", this._p.items], ["objects.json", this._p.object_types], ["rooms.json", this._p.rooms],
      ["pets.json", this._p.pets], ["services.json", this._p.services]]) {
      for (const e of Object.values(pair[1])) {
        const sec = G(e, "market", "");
        if (!isS(sec)) {
          this._err(pair[0], e["id"], "market must be a section id");
        } else if (sec !== "" && !_has(ids, sec)) {
          this._err(pair[0], e["id"], `market '${sec}' is not a section`);
        }
      }
    }
  }

  _check_secondhand(sh, ids) {
    if (!isD(sh)) {
      this._err("pack.json", this._p.id, "market.secondhand must be an object");
      return;
    }
    if (!_has(ids, G(sh, "section"))) {
      this._err("pack.json", this._p.id, "market.secondhand.section must be a section");
    }
    if (!(this._num_at_least(G(sh, "refresh_hours"), 0.0) && gd.float(sh["refresh_hours"]) > 0.0)) {
      this._err("pack.json", this._p.id, "market.secondhand.refresh_hours must be above 0");
    }
    if (!(_is_int(G(sh, "count")) && sh["count"] >= 1)) {
      this._err("pack.json", this._p.id, "market.secondhand.count must be a whole number of at least 1");
    }
    const pf = G(sh, "price_factor");
    const back = this._is_num(this._p.cfg("sell_back_ratio")) ? gd.float(this._p.cfg("sell_back_ratio")) : 0.0;
    if (!(isA(pf) && pf.length === 2 && this._is_num(pf[0]) && this._is_num(pf[1])
        && gd.float(pf[0]) > back && gd.float(pf[0]) <= gd.float(pf[1]) && gd.float(pf[1]) <= 1.0)) {
      this._err("pack.json", this._p.id, "market.secondhand.price_factor must be [lo, hi] with sell_back_ratio < lo <= hi <= 1");
    }
    const from = G(sh, "from");
    if (!(isA(from) && from.every((s) => _has(ids, s)))) {
      this._err("pack.json", this._p.id, "market.secondhand.from must list sections");
    }
  }

  // services.json (see `ServiceSystem`). （services 的字段载入时都转过 int。）
  _check_services() {
    for (const sv of Object.values(this._p.services)) {
      const id = sv["id"];
      const kind = gd.str(G(sv, "kind", ""));
      if (!ServiceSystem.KINDS.includes(kind)) {
        this._err("services.json", id, `kind '${kind}' is unknown`);
        continue;
      }
      const req = G(sv, "requires", {});
      if (!isD(req) || Object.keys(req).some((k) => k !== "object")
          || (gd.has(req, "object") && !_has(this._p.object_types, req["object"]))) {
        this._err("services.json", id, "requires must be {object: an object type}");
      }
      switch (kind) {
        case "adopt": {
          const age = G(sv, "age", [0, 0]);
          if (!(isA(age) && age.length === 2 && this._is_num(age[0]) && this._is_num(age[1]) && age[0] <= age[1])) {
            this._err("services.json", id, "age must be [from, to]");
          }
          if (gd.has(sv, "max_people") && !(_is_int(sv["max_people"]) && sv["max_people"] >= 0)) {
            this._err("services.json", id, "max_people must be a whole number of at least 0");
          }
          break;
        }
        case "speed":
          if (!(this._num_at_least(G(sv, "factor"), 1.0) && this._num_at_least(G(sv, "hours"), 0.0) && gd.float(sv["hours"]) > 0.0)) {
            this._err("services.json", id, "speed needs factor >= 1 and hours > 0");
          } else if (gd.has(sv, "max_hours") && !this._num_at_least(sv["max_hours"], gd.float(sv["hours"]))) {
            this._err("services.json", id, "max_hours must be at least hours");
          }
          break;
        case "yield": {
          const b = G(sv, "bonus");
          if (!(isD(b) && !gd.is_empty(b) && Object.values(b).every((v) => _is_int(v) && v >= 1))) {
            this._err("services.json", id, "bonus must map stocks to whole numbers of at least 1");
          }
          break;
        }
        case "drops":
          if (!this._num_at_least(G(sv, "factor"), 1.0)) {
            this._err("services.json", id, "factor must be a number of at least 1");
          }
          break;
        case "lottery": {
          const prizes = G(sv, "prizes");
          let total = 0.0;
          if (!isA(prizes) || prizes.length === 0) {
            this._err("services.json", id, "prizes must be a non-empty list");
          } else {
            for (const pr of prizes) {
              if (!(isD(pr) && this._num_at_least(G(pr, "chance"), 0.0) && _is_int(G(pr, "amount")) && pr["amount"] >= 0)) {
                this._err("services.json", id, "prizes: each needs a chance and a whole amount");
              } else {
                total += gd.float(pr["chance"]);
              }
            }
            if (total > 1.0) {
              this._err("services.json", id, "prizes: the chances add up to more than 1");
            }
          }
          if (!this._num_at_least(G(sv, "draw_hours"), 0.0)) {
            this._err("services.json", id, "draw_hours must be a number of at least 0");
          }
          if (gd.has(sv, "max_tickets") && !(_is_int(sv["max_tickets"]) && sv["max_tickets"] >= 1)) {
            this._err("services.json", id, "max_tickets must be a whole number of at least 1");
          }
          break;
        }
        case "doctor": {
          if (gd.has(sv, "night_price") && !(_is_int(sv["night_price"]) && sv["night_price"] >= 0)) {
            this._err("services.json", id, "night_price must be a whole number of at least 0");
          }
          const nh = G(sv, "night_hours", []);
          if (!(isA(nh) && (nh.length === 0 || (nh.length === 2 && nh.every((h) => _is_int(h) && h >= 0 && h < 24))))) {
            this._err("services.json", id, "night_hours must be [] or [from, to] in whole hours 0-23");
          }
          for (const f of ["arrive_seconds", "exam_seconds"]) {
            if (!this._num_at_least(G(sv, f, 0), 0.0)) {
              this._err("services.json", id, `${f} must be a number of at least 0`);
            }
          }
          const ef = G(sv, "enters_from", "");
          if (!(isS(ef) && (ef === "" || _has(this._p.rooms, ef)))) {
            this._err("services.json", id, "enters_from must be a room");
          }
          const pa = G(sv, "patient_action", "");
          if (!(isS(pa) && (pa === "" || _has(this._p.actions, pa)))) {
            this._err("services.json", id, "patient_action must be an action id");
          }
          const rs = G(sv, "restores", {});
          if (!(isD(rs) && Object.keys(rs).every((k) => _has(this._p.needs, k) && this._is_num(rs[k])))) {
            this._err("services.json", id, "restores must map needs to numbers");
          }
          for (const f of ["visitor", "look", "well_line"]) {
            if (!isS(G(sv, f, ""))) {
              this._err("services.json", id, `${f} must be a string`);
            }
          }
          break;
        }
        case "helper": {
          if (!(this._num_at_least(G(sv, "days"), 0.0) && gd.float(sv["days"]) > 0.0)) {
            this._err("services.json", id, "days must be above 0");
          } else if (gd.has(sv, "max_days") && !this._num_at_least(sv["max_days"], gd.float(sv["days"]))) {
            this._err("services.json", id, "max_days must be at least days");
          }
          const hours = G(sv, "hours", []);
          if (!(isA(hours) && hours.every((h) => _is_int(h) && h >= 0 && h < 24))) {
            this._err("services.json", id, "hours must list whole hours 0-23");
          }
          const cooks = G(sv, "cooks", "");
          if (!(isS(cooks) && (cooks === "" || _has(this._p.dishes, cooks)))) {
            this._err("services.json", id, "cooks must be a dish id");
          }
          const cons = G(sv, "consumes", {});
          if (!(isD(cons) && Object.values(cons).every((v) => _is_int(v) && v >= 0))) {
            this._err("services.json", id, "consumes must map stocks to whole numbers");
          }
          break;
        }
      }
    }
  }

  // A kind's `livestock` block (see `LivestockSystem`).
  _check_livestock(id, k) {
    const b = G(k, "livestock", {});
    if (!isD(b)) {
      this._err("pets.json", id, "livestock must be an object");
      return;
    }
    if (gd.is_empty(b)) {
      return;
    }
    const pen = G(b, "pen", "");
    if (!(isS(pen) && _has(this._p.rooms, pen))) {
      this._err("pets.json", id, "livestock.pen must be a room");
    }
    if (!this._is_num(G(b, "pen_max", 1)) || gd.float(G(b, "pen_max", 1)) < 1.0) {
      this._err("pets.json", id, "livestock.pen_max must be a number of at least 1");
    }
    if (gd.bool(G(k, "stray", false)) || _s(G(k, "perch", "")) !== "") {
      this._err("pets.json", id, "livestock never strays in and has no perch");
    }
    for (const f of ["weight", "grows_into", "sell", "lays", "young"]) {
      if (!isD(G(b, f, {}))) {
        this._err("pets.json", id, `livestock.${f} must be an object`);
        return;
      }
    }
    const wt = G(b, "weight", {});
    if (!gd.is_empty(wt)) {
      const st = G(wt, "start");
      if (!(isA(st) && st.length === 2 && this._is_num(st[0]) && this._is_num(st[1]) && gd.float(st[0]) > 0.0 && gd.float(st[0]) <= gd.float(st[1]))) {
        this._err("pets.json", id, "livestock.weight.start must be [from, to] above 0");
      }
      for (const f of ["gain_per_day", "lose_per_day", "fed_above", "hungry_below", "min", "max"]) {
        if (gd.has(wt, f) && !(this._is_num(wt[f]) && gd.float(wt[f]) >= 0.0)) {
          this._err("pets.json", id, `livestock.weight.${f} must be a number of at least 0`);
        }
      }
    }
    const g = G(b, "grows_into", {});
    if (!gd.is_empty(g)) {
      if (!_has(this._p.pets, _s(G(g, "kind", ""))) || _s(G(g, "kind", "")) === id) {
        this._err("pets.json", id, "livestock.grows_into.kind must be another kind");
      }
      if (!((gd.has(g, "age") && this._is_num(g["age"])) || (gd.has(g, "weight") && this._is_num(g["weight"]) && !gd.is_empty(wt)))) {
        this._err("pets.json", id, "livestock.grows_into needs an age or (with weight) a weight");
      }
    }
    const s = G(b, "sell", {});
    if (!gd.is_empty(s) && !((gd.has(s, "per_weight") && this._is_num(s["per_weight"]) && !gd.is_empty(wt)) || (gd.has(s, "price") && this._is_num(s["price"])))) {
      this._err("pets.json", id, "livestock.sell needs a price or (with weight) a per_weight");
    }
    const l = G(b, "lays", {});
    if (!gd.is_empty(l)) {
      if (!_has(this._p.collectibles, _s(G(l, "collectible", "")))) {
        this._err("pets.json", id, "livestock.lays.collectible must be a collectible");
      }
      if (!(this._is_num(G(l, "per_day")) && gd.float(l["per_day"]) >= 0.0)) {
        this._err("pets.json", id, "livestock.lays.per_day must be a number of at least 0");
      }
    }
    const y = G(b, "young", {});
    if (!gd.is_empty(y)) {
      const yk = _s(G(y, "kind", ""));
      if (!(_has(this._p.pets, yk) && isD(G(this._p.pets[yk], "livestock")) && _s(G(this._p.pets[yk]["livestock"], "pen", "")) === _s(pen))) {
        this._err("pets.json", id, "livestock.young.kind must be livestock of the same pen");
      }
      const c = G(y, "count", [1, 1]);
      if (!(isA(c) && c.length === 2 && this._whole(c[0]) && this._whole(c[1]) && gd.float(c[0]) >= 1.0 && gd.float(c[0]) <= gd.float(c[1]))) {
        this._err("pets.json", id, "livestock.young.count must be [from, to] whole numbers of at least 1");
      }
      for (const f of ["chance_per_day", "hours"]) {
        if (!(this._is_num(G(y, f)) && gd.float(y[f]) >= 0.0)) {
          this._err("pets.json", id, `livestock.young.${f} must be a number of at least 0`);
        }
      }
    }
  }

  // The `pets` settings for livestock: `start` [{kind, count}] and `buyer`.
  _check_livestock_config(c) {
    const st = G(c, "start", []);
    if (!isA(st) || !st.every((e) => isD(e) && _has(this._p.pets, _s(G(e, "kind", "")))
        && this._whole(G(e, "count", 1)) && gd.float(G(e, "count", 1)) >= 1.0)) {
      this._err("pack.json", this._p.id, "pets.start must be [{kind, count}] of pets.json kinds");
    }
    const b = G(c, "buyer", {});
    if (!isD(b)) {
      this._err("pack.json", this._p.id, "pets.buyer must be an object");
      return;
    }
    if (gd.is_empty(b)) {
      return;
    }
    const kinds = G(b, "kinds", []);
    if (!(isA(kinds) && kinds.every((k) => _has(this._p.pets, k) && isD(G(this._p.pets[k], "livestock"))
        && !gd.is_empty(G(this._p.pets[k]["livestock"], "sell", {}))))) {
      this._err("pack.json", this._p.id, "pets.buyer.kinds must be livestock kinds that sell");
    }
    if (!(this._is_num(G(b, "chance_per_hour")) && gd.float(b["chance_per_hour"]) >= 0.0 && gd.float(b["chance_per_hour"]) <= 1.0)) {
      this._err("pack.json", this._p.id, "pets.buyer.chance_per_hour must be from 0 to 1");
    }
    for (const f of ["ttl_hours", "factor"]) {
      if (!(this._is_num(G(b, f)) && gd.float(b[f]) > 0.0)) {
        this._err("pack.json", this._p.id, `pets.buyer.${f} must be a number above 0`);
      }
    }
  }

  // A whole number (JSON gives every number as a float).
  _whole(v) {
    return this._is_num(v) && gd.float(v) === Math.floor(gd.float(v));
  }
}
