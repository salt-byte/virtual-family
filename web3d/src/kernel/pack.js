// pack.gd 逐行照译（见 CONVENTIONS.md）。
// A loaded theme pack: every JSON file under one directory, indexed by id, with
// documented defaults filled in. Loading never raises engine errors; every problem
// (missing file, bad JSON, bad reference) is recorded in `errors` as
// "<file>: <entry id>: <message>" ("*" stands for a whole-file problem).
//
// Number typing: counts, sizes, money, minutes and levels are ints; need magnitudes
// (start, drain, per-hour amounts, penalties, action needs) stay floats as in JSON.
//
// 整数/浮点：JS 只有一种数字。Godot 里 _as_int 把「整数值的浮点」变成 int，JS 里数值不变（no-op），
// 结构照原文保留。读进来的 JSON 数字在 Godot 是 float，所以对原始 JSON 值做 str() 时用 _jstr（数字按浮点写，"3.0"）。
// 字典一律普通对象；注意 JS 对象里「像整数的字符串键」（如 id "1"）会排到前面，和 Godot 的插入顺序不同。

import * as gd from './gd.js';
import { PackValidator } from './pack_validator.js';

// 读文件的方式（node 的 fs 或浏览器传进来的 files），按 Pack 实例存，不加到 Pack 的字段里。
const IO = new WeakMap();

// str() of a raw JSON value: Godot's JSON parser gives every number as a float ("3.0").
function _floats(v) {
  if (typeof v === 'number') return gd.F(v);
  if (Array.isArray(v)) return v.map(_floats);
  if (gd.isDict(v)) { const o = {}; for (const k of Object.keys(v)) o[k] = _floats(v[k]); return o; }
  return v;
}
function _jstr(v) { return gd.str(_floats(v)); }

// node 里同步拿 fs（浏览器里没有 process，返回 null；模块照样能加载）。
function _node_fs() {
  const p = globalThis.process;
  if (p && typeof p.getBuiltinModule === 'function') return p.getBuiltinModule('node:fs');
  return null;
}

export class Pack {
  static FILES = {
    "needs": "needs.json", "actions": "actions.json", "object_types": "objects.json",
    "rooms": "rooms.json", "livelihoods": "livelihoods.json", "items": "items.json",
    "illnesses": "illnesses.json", "mess_types": "messes.json",
    "collectibles": "collectibles.json", "goals": "goals.json",
  };
  // Files a pack may leave out; without them the feature is simply absent.
  static OPTIONAL_FILES = {"wishes": "wishes.json", "stories": "stories.json", "dishes": "dishes.json",
    "pets": "pets.json", "festivals": "festivals.json", "letters": "letters.json", "services": "services.json",
    "asks": "asks.json"};

  // 注意：Godot 里 2.0、1.0 这类是 float，JS 写成 2.0 也就是 2；_coerce_like 的「d is int」在 JS 分不出（见那里）。
  static DEFAULT_CONFIG = {
    "hours_per_year": 2.0, "offline_cap_hours": 48, "offline_need_floor": 15,
    "stages": [{"id": "baby", "from": 0}, {"id": "child", "from": 2}, {"id": "adult", "from": 18}, {"id": "elder", "from": 55}],
    "lifespan": [60, 75], "adopt_age": [22, 29], "start_money": 200, "sleep_hours": [22, 6],
    "proposal_first_min": 15, "proposal_after_decline_min": 45, "proposal_interval_hours": 24,
    "proposal_ttl_hours": 24, "praise_need": "", "praise_gain": 5, "praise_decay_per_hour": 1,
    "praise_window_min": 10, "praise_annoy_count": 3, "work_needs_min": {},
    "illness_daily_chance": 0.15, "collectible_interval_min": 20, "collectible_max": 3,
    "collectible_ttl_min": 60, "sell_back_ratio": 0.5, "repeat_factor": 0.3,
    "start_objects": [],
    "step_seconds": 60,
    "action_speed": 1.0,
    "repeat_memory": 1, "choice_pool": 3,
    // Wishes (only with a wishes.json): the chance per game hour that someone without a wish
    // forms one, the mood lost when a mood wish runs out, and how long the thanks lasts
    // (game minutes on the fast action clock).
    "wish_chance_per_hour": 0.3, "wish_miss_penalty": 10, "wish_thanks_min": 2,
    // A wish to do something (kind "do") makes the wished actions score this many times
    // higher for the one who holds it.
    "wish_do_factor": 3.0,
    // Low mood (off while mood_low_below is 0): the praise need below the line for
    // mood_sad_after_hours makes a person sad, for mood_depressed_after_hours depressed; above
    // mood_recover_above for mood_recover_hours lifts depression to sadness, and sadness clears
    // after mood_sad_recover_hours. While depressed, actions that do not require the mood
    // score x mood_depressed_factor and mood_depressed_drain adds need drain per hour.
    "mood_low_below": 0, "mood_sad_after_hours": 6, "mood_depressed_after_hours": 24,
    "mood_recover_above": 50, "mood_recover_hours": 12, "mood_sad_recover_hours": 3,
    "mood_depressed_factor": 1.0, "mood_depressed_drain": {},
    // Attention (off while mood_care_hours is 0): once nobody has praised a person, used
    // something on them or granted their wish for mood_care_hours, their own actions only
    // lift the praise need up to a ceiling that sinks mood_neglect_per_hour per further hour,
    // down to mood_neglect_floor.
    "mood_care_hours": 0, "mood_neglect_per_hour": 2.0, "mood_neglect_floor": 10,
    // Story fragments (only with a stories.json): one per story_interval_min on average,
    // lying about for story_ttl_min.
    "story_interval_min": 240, "story_ttl_min": 600,
    // Keep what is picked up (see `CollectibleSystem`): every find goes into the box and the
    // player sells the extras; false sells duplicates on the spot.
    "collect_keep": false,
    // Births (off while empty; see `BirthSystem` for the keys).
    "births": {},
    // The ground plan the view draws (off while empty): map size in cells, an optional
    // compound wall, door openings, fences and ground decor. The sim never reads it; see
    // `PackValidator._check_site` for the keys.
    "site": {},
    // Seasons and weather (off while empty; see `WeatherSystem` and
    // `PackValidator._check_seasons` for the keys).
    "seasons": {},
    // Pay for a clean house (off while empty): `amount` coins when the last mess is cleaned
    // away, at most once per local day.
    "clean_reward": {},
    // Carrying what is picked up or swept to its place (see `CarrySystem`): `cell_s` seconds
    // a cell of the way, `drop_s` to put it down. Only types with `stow` are carried.
    "carry": {"cell_s": 0.5, "drop_s": 3.0},
    // Animals (off while empty or without a pets.json; see `PetSystem` and
    // `PackValidator._check_pets` for the keys).
    "pets": {},
    // Letters to the player (off while empty or without a letters.json; see `LetterSystem`
    // and `PackValidator._check_letters` for the keys).
    "letters": {},
    // How often (game minutes) people look at forming a new wish: the mood wishes, with the
    // chance per hour scaled to the look, and the body wishes (a need fallen low). 60: at the
    // turn of each hour, as before these existed.
    "wish_check_min": 60, "need_wish_check_min": 60,
    // Asks (only with an asks.json; see `AskSystem`): how often (seconds) people look at
    // asking, the chance per hour of an ask that is not about a need, how long an ask waits
    // for the player, how long someone then tries to deal with it themselves, the least time
    // between two asks of one person and before the same unanswered ask comes again, the
    // praise need lost when ignored, and the factor on the scores of what deals with it.
    "ask_check_s": 30, "ask_chance_per_hour": 0.0, "ask_wait_s": 75, "ask_self_s": 90,
    "ask_gap_s": 60, "ask_again_s": 600, "ask_ignored": 2.0, "ask_self_factor": 4.0,
    // What a person feels right now (off while empty; see `FeelingSystem`): rules in order,
    // the first that holds gives the words.
    "feelings": [],
    // Sharing earnings with the player (off while empty; see `ShareSystem` for the keys).
    "share": {},
    // The market (off while empty: then the catalogue groups goods by what they are). See
    // `MarketSystem` and `PackValidator._check_market` for the keys: `sections` (order and
    // names), `default` (section per kind of goods) and `secondhand` (the used-goods stall).
    "market": {},
  };

  // Per-file field defaults (applied to every entry that lacks the key).
  // （"weight": 1.0、"joy": 5.0、"size": 0.6 等在 Godot 是 float。）
  static ENTRY_DEFAULTS = {
    "actions": {"object": "", "needs": {}, "base": 0, "hours": [], "tags": [], "praiseable": true,
      "consumes": {}, "work": {}, "mess": {}, "cleans": "", "picks": false, "requires": {},
      "slow": false, "rooms": [], "completes_story": "", "tends": {}, "serves": "", "eats": [],
      "yields": {}, "seasons": [], "weather": [], "not_wet": false, "pet": {},
      "festivals": [], "outing": {}, "mourns": false},
    "object_types": {"outdoor": false, "capacity": 1, "fixed": false, "keepsake": false, "market": ""},
    "collectibles": {"rooms": [], "keepsake": false},
    "wishes": {"likes": [], "stages": [], "weight": 1.0, "festival": "", "actions": []},
    "asks": {"likes": [], "stages": [], "weight": 1.0, "actions": [], "items": [], "joy": 5.0, "icon": ""},
    "dishes": {"on": [], "leaves": "", "ttl_hours": 0, "max_out": 1, "scraps": ""},
    "pets": {"price": 0, "stray": false, "names": [], "lifespan": [10, 14], "age": [1, 2], "drains": {},
      "home": [], "perch": "", "actions": [], "wishes": [], "perks": {}, "thanks": "", "size": 0.6, "market": "",
      "idle": "", "livestock": {}},
    "rooms": {"outdoor": false, "props": [], "outside": false, "market": ""},
    "items": {"stock": {}, "cures": "", "needs": {}, "work": {}, "childhood": {}, "pet": {}, "market": "",
      "festivals": []},
    "services": {"market": "", "price_step": 0, "requires": {}, "category": ""},
    "festivals": {"boost": {}, "wish_chance": 0.5, "banner": "", "start_text": "", "end_text": ""},
    "needs": {"when_empty": {}},
    "letters": {"hand": [], "weight": 1.0, "if": {}, "choices": [], "sign": "", "from": "", "story": "", "on": ""},
  };

  // Field defaults of a pet's own action (an entry of a pets.json kind's `actions`).
  // （"chance": 1.0 在 Godot 是 float。）
  static PET_ACTION_DEFAULTS = {"duration_min": 10, "base": 1, "object": "", "rooms": [], "hours": [],
    "weather": [], "wet": false, "sick": false, "follows": "", "scraps": "", "needs": {}, "mess": {}, "above": {}, "every_hours": 0,
    "on": "", "chance": 1.0, "trot": 0, "pace": "", "rest": false, "brood": false};

  // Fields that are always whole numbers (JSON gives floats, so they are converted on load).
  static INT_FIELDS = {
    "actions": ["duration_min", "base"],
    "object_types": ["price", "w", "h", "capacity"],
    "rooms": ["w", "h", "build_cost", "x", "y"],
    "items": ["price"],
    "illnesses": ["weight"],
    "collectibles": ["value", "weight"],
    "goals": ["reward"],
    "dishes": ["portions", "max_out"],
    "pets": ["price"],
    "services": ["price", "price_step"],
  };

  constructor() {
    this.id = "";
    this.errors = [];
    this.config = {};
    this.needs = {};
    this.actions = {};
    this.object_types = {};
    this.rooms = {};
    this.livelihoods = {};
    this.items = {};
    this.illnesses = {};
    this.mess_types = {};
    this.collectibles = {};
    this.goals = {};
    this.wishes = {};
    // Small requests of the player (optional asks.json; see `AskSystem`).
    this.asks = {};
    // ask id -> `AskSystem.fixers` (built on first use).
    this.ask_fixers = {};
    this.stories = {};
    // Cooked food that waits on a table to be eaten (optional dishes.json; see `DishSystem`).
    this.dishes = {};
    // Kinds of animals (optional pets.json; see `PetSystem`).
    this.pets = {};
    // Feast days on real dates or at fixed points of the year (optional festivals.json; see
    // `FestivalSystem`).
    this.festivals = {};
    // `FestivalSystem`'s prepared calendar (built on first use).
    this.festival_prep = {};
    // festival id -> `FestivalSystem.boosts` for it (built on first use).
    this.festival_boosts = {};
    // Letter templates (optional letters.json; see `LetterSystem`).
    this.letters = {};
    // Services and upgrades sold at the market (optional services.json; see `ServiceSystem`).
    this.services = {};
    // pet action id -> its entry, over every kind (filled by `PetSystem.action`).
    this.pet_actions = {};
    this.names = {};
    // Raw parsed file contents by file name, as read; used by the validator.
    this.raw = {};
    // The actions' constant parts, prepared by `AutonomySystem` on first use.
    this.autonomy_table = [];
    // stage id -> the entries of `autonomy_table` open to that stage, in pack order.
    this.autonomy_by_stage = {};
    // "stage|track" -> `autonomy_by_stage[stage]` without the work actions of other tracks.
    this.autonomy_by_stage_track = {};
    // "likes|dislikes|hour|rooms built" -> per action the yes/no bits `AutonomySystem` reuses.
    this.autonomy_flags = {};
    // `LivelihoodSystem.adult_age`, kept with the stages array it was read from.
    this.adult_age = -1.0;
    this.adult_age_src = null;
    this.adult_age_n = -1;
    // `WeatherSystem`'s prepared constants (built on first use).
    this.weather_prep = {};
    // `MessSystem`'s spawning mess types (built on first use).
    this.mess_spawning = [];
    // object type -> index, for the types actions use (see `AutonomySystem.Info.obj_ix`).
    this.autonomy_obj_types = {};
    // The need ids in pack order (indexes of `AutonomySystem.Info.need_ix`). (PackedStringArray)
    this.autonomy_need_ids = [];
    // action id -> its position in `autonomy_table`.
    this.autonomy_index = {};
    // True when every action's `hours` window has whole-hour bounds (set with `autonomy_table`).
    this.autonomy_whole_hours = true;
    // Per action of `autonomy_table` (by `Info.idx`): [flag bits, `base`, `gain_max`] as packed
    // arrays (see `AutonomySystem._table`).
    this.autonomy_soa = [];
    // action id -> what `AutonomySystem._progress` reads of it on every step.
    this.autonomy_progress = {};
    // `GoalSystem`'s goals table (built on first use).
    this.goal_table = [];
    // livelihood id -> {action id: affinity matches}, prepared by `LivelihoodSystem`.
    this.affinity_table = {};
    // The needs' drains as plain arrays, prepared by `NeedsSystem` on first use.
    this.needs_table = [];
    // mess type -> [need ids, penalty per hour], prepared by `MessSystem`.
    this.mess_penalties = {};
    // `stages` as parallel arrays (ids, starting ages), rebuilt when the array is replaced or
    // changes size (see `stage_of`).
    this._stage_src = null;
    this._stage_n = -1;
    this._stage_ids = [];    // PackedStringArray
    this._stage_from = [];   // PackedFloat64Array
    // The age (years) at which the baby stage ends, worked out on first use (see `baby_until`).
    this._baby_until = -1.0;
  }

  // The id of the stage someone of `age` years is in: the last stage (in `stages` order) whose
  // `from` is at most `age`; "" before the first. Called on every step, so the stages are read
  // into plain arrays once.
  stage_of(age) {
    const stages = gd.get(this.config, "stages");
    if (!(stages === this._stage_src) || stages.length !== this._stage_n) {
      this._stage_src = stages;
      this._stage_n = stages.length;
      this._stage_ids = [];
      this._stage_from = [];
      for (const st of stages) {
        this._stage_ids.push(_jstr(st["id"]));
        this._stage_from.push(gd.float(st["from"]));
      }
    }
    let result = "";
    for (let k = 0; k < this._stage_from.length; k++) {
      if (age >= this._stage_from[k]) {
        result = this._stage_ids[k];
      }
    }
    return result;
  }

  // The age (years) at which the baby stage ends: where the next stage starts (0 when the pack
  // has no baby stage, INF when nothing follows it). Read on the hot path instead of `stage`.
  baby_until() {
    if (this._baby_until < 0.0) {
      this._baby_until = 0.0;
      const stages = gd.get(this.config, "stages");
      if (Array.isArray(stages)) {
        let seen = false;
        for (const st of stages) {
          if (!gd.isDict(st)) {
            continue;
          }
          if (seen) {
            this._baby_until = gd.float(gd.get(st, "from", 0.0));
            seen = false;
            break;
          }
          if (_jstr(gd.get(st, "id", "")) === "baby") {
            seen = true;
            this._baby_until = Infinity;
          }
        }
        if (seen) {
          this._baby_until = Infinity;
        }
      }
    }
    return this._baby_until;
  }

  // node 里从目录读（同步，用 fs）。
  static load_dir(dir) {
    const fs = _node_fs();
    const io = {
      dir_exists: (d) => {
        if (fs === null) return false;
        try { return fs.statSync(d).isDirectory(); } catch (e) { return false; }
      },
      file_exists: (path) => {
        if (fs === null) return false;
        try { return fs.statSync(path).isFile(); } catch (e) { return false; }
      },
      read_text: (path) => fs.readFileSync(path, 'utf8'),
    };
    return Pack._load(dir, io);
  }

  // 浏览器用：files = { "pack.json": 解析好的对象（或 JSON 文字）, ... }。
  // 传进来的对象先深拷贝一份（相当于 Godot 每次重新解析文件），Pack 改它不会动到调用方的。
  static load_files(files) {
    const io = {
      dir_exists: (d) => files !== null && files !== undefined && typeof files === 'object',
      file_exists: (path) => Object.prototype.hasOwnProperty.call(files, path.slice(path.lastIndexOf("/") + 1)),
      read_text: null,
      read_value: (path) => {
        const v = files[path.slice(path.lastIndexOf("/") + 1)];
        return typeof v === 'string' ? { text: v } : { value: gd.duplicate(v === undefined ? null : v, true) };
      },
    };
    return Pack._load("", io);
  }

  // static func load_dir(dir: String) -> Pack 的本体（读文件的方式由 io 给）。
  static _load(dir, io) {
    const p = new Pack();
    IO.set(p, io);
    if (!io.dir_exists(dir)) {
      p.errors.push(`pack: *: directory not found: ${dir}`);
      return p;
    }
    const base = dir.endsWith("/") ? dir.slice(0, -1) : dir;
    const pack_json = p._read_json(base, "pack.json");
    let pack_dict = {};
    if (gd.isDict(pack_json)) {
      pack_dict = pack_json;
    } else if (pack_json !== null) {
      p.errors.push("pack.json: *: must be a JSON object");
    }
    const names_json = p._read_json(base, "names.json");
    if (gd.isDict(names_json)) {
      p.names = names_json;
    } else if (names_json !== null) {
      p.errors.push("names.json: *: must be a JSON object");
    }
    for (const key of Object.keys(Pack.FILES)) {
      const file = Pack.FILES[key];
      const data = p._read_json(base, file);
      if (data === null) {
        continue;
      }
      if (!Array.isArray(data)) {
        p.errors.push(`${file}: *: must be a JSON array`);
        continue;
      }
      p[key] = p._index(file, key, data);
    }
    for (const key of Object.keys(Pack.OPTIONAL_FILES)) {
      const file = Pack.OPTIONAL_FILES[key];
      if (!io.file_exists(base + "/" + file)) {
        continue;
      }
      const data = p._read_json(base, file);
      if (data === null) {
        continue;
      }
      if (!Array.isArray(data)) {
        p.errors.push(`${file}: *: must be a JSON array`);
        continue;
      }
      p[key] = p._index(file, key, data);
    }
    p._build_config(pack_dict);
    p.id = _jstr(gd.get(pack_dict, "id", ""));
    p._apply_defaults();
    p.errors.push(...PackValidator.validate(p));
    IO.delete(p);
    return p;
  }

  is_valid() {
    return this.errors.length === 0;
  }

  // Config value, with the documented default when the pack does not set it.
  cfg(key) {
    return gd.get(this.config, key);
  }

  _read_json(dir, file) {
    const io = IO.get(this);
    const path = dir + "/" + file;
    if (!io.file_exists(path)) {
      this.errors.push(`${file}: *: file missing`);
      return null;
    }
    let data;
    const got = io.read_value ? io.read_value(path) : { text: io.read_text(path) };
    if (Object.prototype.hasOwnProperty.call(got, 'value')) {
      data = got.value;
    } else {
      try {
        data = JSON.parse(got.text);
      } catch (e) {
        // TODO(翻译): Godot 的 JSON 报错行号和文字（parser.get_error_line/get_error_message）和 JS 的不同，
        // 这里只能给近似的（行号按 JS 报的位置算，文字是 JS 的）。合法的包不会走到这里。
        const m = /position (\d+)/.exec(String(e.message));
        const line = m ? got.text.slice(0, Number(m[1])).split("\n").length : 0;
        this.errors.push(`${file}: *: invalid JSON (line ${line}): ${e.message}`);
        return null;
      }
    }
    if (data === null) {
      this.errors.push(`${file}: *: must be a JSON ${["pack.json", "names.json"].includes(file) ? "object" : "array"}`);
      return null;
    }
    this.raw[file] = data;
    return data;
  }

  _index(file, key, data) {
    const out = {};
    for (let i = 0; i < data.length; i++) {
      const e = data[i];
      if (!gd.isDict(e)) {
        this.errors.push(`${file}: #${i}: entry must be an object`);
        continue;
      }
      const eid = _jstr(gd.get(e, "id", ""));
      if (eid === "") {
        this.errors.push(`${file}: #${i}: missing id`);
        continue;
      }
      if (gd.has(out, eid)) {
        this.errors.push(`${file}: ${eid}: duplicate id`);
        continue;
      }
      const entry = gd.duplicate(e, true);
      for (const f of gd.get(Pack.INT_FIELDS, key, [])) {
        if (gd.has(entry, f)) {
          entry[f] = Pack._as_int(entry[f]);
        }
      }
      out[eid] = entry;
    }
    return out;
  }

  _build_config(pack_dict) {
    this.config = gd.duplicate(Pack.DEFAULT_CONFIG, true);
    for (const k of Object.keys(pack_dict)) {
      this.config[k] = gd.has(Pack.DEFAULT_CONFIG, k) ? Pack._coerce_like(pack_dict[k], Pack.DEFAULT_CONFIG[k]) : pack_dict[k];
    }
  }

  _apply_defaults() {
    // Stages are read in age order everywhere, so sort them by `from` (when well-formed).
    const stages = this.config["stages"];
    if (Array.isArray(stages) && stages.every((s) => gd.isDict(s) && typeof gd.get(s, "from") === 'number')) {
      gd.gdSort(stages, (a, b) => gd.float(a["from"]) < gd.float(b["from"]));
    }
    for (const key of Object.keys(Pack.ENTRY_DEFAULTS)) {
      const defaults = Pack.ENTRY_DEFAULTS[key];
      for (const e of Object.values(this[key])) {
        for (const f of Object.keys(defaults)) {
          if (!gd.has(e, f)) {
            e[f] = (Array.isArray(defaults[f]) || gd.isDict(defaults[f])) ? gd.duplicate(defaults[f], true) : defaults[f];
          }
        }
      }
    }
    const stage_ids = [];
    if (Array.isArray(this.config["stages"])) {
      for (const s of this.config["stages"]) {
        if (gd.isDict(s) && _jstr(gd.get(s, "id", "")) !== "baby") {
          stage_ids.push(_jstr(gd.get(s, "id", "")));
        }
      }
    }
    if (Array.isArray(this.config["start_objects"])) {
      for (const so of this.config["start_objects"]) {
        if (gd.isDict(so)) {
          for (const f of ["x", "y"]) {
            if (gd.has(so, f)) {
              so[f] = Pack._as_int(so[f]);
            }
          }
        }
      }
    }
    this.config["site"] = Pack._deep_ints(this.config["site"]);
    this.config["seasons"] = Pack._deep_ints(this.config["seasons"]);
    this.config["clean_reward"] = Pack._deep_ints(this.config["clean_reward"]);
    this.config["market"] = Pack._deep_ints(this.config["market"]);
    for (const sv of Object.values(this.services)) {
      for (const f of Object.keys(sv)) {
        if (!["price", "price_step"].includes(f)) {
          sv[f] = Pack._deep_ints(sv[f]);
        }
      }
    }
    for (const r of Object.values(this.rooms)) {
      if (Array.isArray(r["props"])) {
        for (const pr of r["props"]) {
          if (gd.isDict(pr)) {
            for (const f of ["x", "y"]) {
              if (gd.has(pr, f)) {
                pr[f] = Pack._as_int(pr[f]);
              }
            }
          }
        }
      }
    }
    for (const a of Object.values(this.actions)) {
      if (!gd.has(a, "stages")) {
        a["stages"] = gd.duplicate(stage_ids);
      }
      if (Array.isArray(a["hours"])) {
        a["hours"] = a["hours"].map((x) => Pack._as_int(x));
      }
      if (gd.isDict(a["consumes"])) {
        for (const k of Object.keys(a["consumes"])) {
          a["consumes"][k] = Pack._as_int(a["consumes"][k]);
        }
      }
      if (gd.isDict(a["yields"])) {
        for (const k of Object.keys(a["yields"])) {
          a["yields"][k] = Pack._as_int(a["yields"][k]);
        }
      }
    }
    for (const k of Object.values(this.pets)) {
      if (Array.isArray(k["actions"])) {
        for (const a of k["actions"]) {
          if (!gd.isDict(a)) {
            continue;
          }
          for (const f of Object.keys(Pack.PET_ACTION_DEFAULTS)) {
            if (!gd.has(a, f)) {
              const d = Pack.PET_ACTION_DEFAULTS[f];
              a[f] = (Array.isArray(d) || gd.isDict(d)) ? gd.duplicate(d, true) : d;
            }
          }
          for (const f of ["duration_min", "base", "trot"]) {
            a[f] = Pack._as_int(a[f]);
          }
          if (Array.isArray(a["hours"])) {
            a["hours"] = a["hours"].map((x) => Pack._as_int(x));
          }
        }
      }
    }
    for (const it of Object.values(this.items)) {
      if (gd.isDict(it["stock"])) {
        for (const k of Object.keys(it["stock"])) {
          it["stock"][k] = Pack._as_int(it["stock"][k]);
        }
      }
    }
    for (const n of Object.values(this.needs)) {
      if (!Array.isArray(gd.get(n, "labels"))) {
        continue;
      }
      for (const l of n["labels"]) {
        if (gd.isDict(l) && gd.has(l, "below")) {
          l["below"] = Pack._as_int(l["below"]);
        }
      }
      // `l.get("below") is int`：_as_int 之后整数值就算 int（见 _is_int）。
      if (n["labels"].every((l) => gd.isDict(l) && _is_int(gd.get(l, "below")))) {
        gd.gdSort(n["labels"], (a, b) => a["below"] < b["below"]);
      }
    }
    for (const lv of Object.values(this.livelihoods)) {
      if (!Array.isArray(gd.get(lv, "levels"))) {
        continue;
      }
      for (const level of lv["levels"]) {
        if (gd.isDict(level)) {
          for (const f of ["daily_income", "progress_to_next"]) {
            if (gd.has(level, f)) {
              level[f] = Pack._as_int(level[f]);
            }
          }
        }
      }
    }
    for (const g of Object.values(this.goals)) {
      if (gd.isDict(gd.get(g, "when"))) {
        for (const f of ["amount", "count", "level"]) {
          if (gd.has(g["when"], f)) {
            g["when"][f] = Pack._as_int(g["when"][f]);
          }
        }
      }
    }
  }

  // `v` with every whole-number float inside it (at any depth) turned into an int.
  // （JS 里数值不变；结构照原文：数组、字典都会换成新的。）
  static _deep_ints(v) {
    if (Array.isArray(v)) {
      return v.map((x) => Pack._deep_ints(x));
    }
    if (gd.isDict(v)) {
      const out = {};
      for (const k of Object.keys(v)) {
        out[k] = Pack._deep_ints(v[k]);
      }
      return out;
    }
    return Pack._as_int(v);
  }

  // Godot: `v is float and v == floorf(v) and absf(v) < 1e15` → int(v)。JS 里值不变（-0 变成 0）。
  static _as_int(v) {
    if (typeof v === 'number' && v === Math.floor(v) && Math.abs(v) < 1e15) {
      return Math.trunc(v) + 0;
    }
    return v;
  }

  // Converts whole-number floats to int wherever the default has an int in that position.
  // `d is int`：JS 分不出默认值 2.0（float）和 2（int），这里按 Number.isInteger 判断；
  // 对 float 默认值也走 _as_int，但 _as_int 在 JS 里不改数值，所以结果完全一样。
  static _coerce_like(v, d) {
    if (typeof d === 'number' && Number.isInteger(d)) {
      return Pack._as_int(v);
    }
    if (Array.isArray(d) && Array.isArray(v) && !(d.length === 0)) {
      const out = [];
      for (let i = 0; i < v.length; i++) {
        out.push(Pack._coerce_like(v[i], d[Math.min(i, d.length - 1)]));
      }
      return out;
    }
    if (gd.isDict(d) && gd.isDict(v)) {
      const out2 = {};
      for (const k of Object.keys(v)) {
        out2[k] = gd.has(d, k) ? Pack._coerce_like(v[k], d[k]) : v[k];
      }
      return out2;
    }
    return v;
  }
}

// Godot 的 `x is int`，用在已经 _as_int 过的值上：整数值（且 < 1e15）就是 int。
function _is_int(v) {
  return typeof v === 'number' && Number.isInteger(v) && Math.abs(v) < 1e15;
}
