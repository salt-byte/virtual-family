// 照 game/kernel/sim/autonomy_system.gd 逐行翻。
// The action table in motion: idle people score what they can do and pick one; running
// actions pay out their need effects step by step. Commands (drag, chores, illness) reuse
// `can_do` / `start` / `cancel`. Object occupancy is derived from `Person.current`, so a
// cancelled, finished or dead person frees their object by simply no longer holding it.
import * as gd from './gd.js';
import { WeatherSystem } from './weather_system.js';
import { PetSystem } from './pet_system.js';
import { FestivalSystem } from './festival_system.js';
import { WishSystem } from './wish_system.js';
import { AskSystem } from './ask_system.js';
import { StorySystem } from './story_system.js';
import { DishSystem } from './dish_system.js';
import { FamilySystem } from './family_system.js';
import { MessSystem } from './mess_system.js';
import { CollectibleSystem } from './collectible_system.js';
import { IllnessSystem } from './illness_system.js';
import { ServiceSystem } from './service_system.js';
import { EconomySystem } from './economy_system.js';
import { OutingSystem } from './outing_system.js';
import { LivelihoodSystem } from './livelihood_system.js';
import { CarrySystem } from './carry_system.js';

// `Info` flags by `Info.idx` (`pack.autonomy_soa`).
const _B_GATED = 1;
const _B_OBJECT = 2;
const _B_WORK = 4;
const _B_REQ = 8;
const _B_TEND = 16;
const _B_PET = 32;
const _B_MOOD = 64;
const _B_KIND = 128;
const _B_CONSUMES = 256;
const _B_NEEDS = 512;
const _B_CLEANS = 1024;

const _F_TAGS = 1;  // a tag of the action is among the person's likes or dislikes
const _F_HOURS = 2;  // the hour is outside the action's `hours`
const _F_NOWHERE = 4;  // the action names rooms and none of them is built
const _F_OFF = 8;  // the season, weather or wet ground rules the action out (factor 0)

const TARGET_PERSON = 'person';
const TARGET_DISH = 'dish';
const TARGET_PET = 'pet';
const TARGET_PATIENT = 'patient';

// The constant parts of one action, read once per pack (see `_table`).
class Info {
  constructor() {
    this.id = '';
    this.stages = [];
    this.object = '';
    this.has_work = false;
    this.track = '';
    this.requires = {};
    this.has_requires = false;
    this.kind = '';
    this.consumes = {};
    this.has_consumes = false;
    this.base = 0.0;
    this.need_ids = [];
    // max(effect, 0) of each need in `need_ids`, as `_score` uses it
    this.need_gains = [];
    this.tags = [];
    this.has_hours = false;
    this.hours = [];
    // `hours` as floats, and whether the window wraps past midnight
    this.hour_from = 0.0;
    this.hour_to = 0.0;
    this.hours_wrap = false;
    // slow with an `hours` window: it ends as soon as the hour is outside the window
    this.slow_in_hours = false;
    // the rooms an action without an object happens in ([]: anywhere)
    this.rooms = [];
    this.has_rooms = false;
    // the story this action completes ("": none)
    this.story = '';
    this.has_story = false;
    // only while someone of the family has died (`mourns`)
    this.mourns = false;
    // only during one of these festivals
    this.fests = [];
    this.has_fests = false;
    // slow_in_hours, has_story, has_serves or mourns
    this.gated = false;
    // true when `requires` names a mood
    this.mood_req = false;
    this.mood = '';
    // what the action does for the baby it is aimed at (`tends`)
    this.tend_ids = [];
    this.tend_gains = [];
    // carries the pack's births `avoid_tag`
    this.avoid = false;
    // `requires.pregnant`: 1 only while pregnant, 0 only while not, -1 either way
    this.preg = -1;
    // true for an action that cares for a baby (`tends`)
    this.tend = false;
    this.has_object = false;
    this.has_kind = false;
    // position in `_table`
    this.idx = 0;
    // the `capacity` of the object type (1 without an object)
    this.capacity = 1;
    // the dish this action puts out ("": none)
    this.serves = '';
    this.has_serves = false;
    // where it happens for the weather (`WeatherSystem.place_kind`)
    this.place_kind = 0;
    // `object` as an index into `pack.autonomy_obj_types` (-1: no object)
    this.obj_ix = -1;
    // `need_ids` as indexes into the pack's needs (PackedInt32Array)
    this.need_ix = [];
    // the mess type it cleans ("": none)
    this.cleans = '';
    // the most its needs (or the baby's) can add to `base`
    this.gain_max = 0.0;
    // `requires` is only `need_below`: the needs by index and their lines
    this.req_fast = false;
    this.req_ix = [];  // PackedInt32Array
    this.req_below = [];  // PackedFloat64Array
    // pet care
    this.pet = false;
    this.pet_kinds = [];
    this.pet_ids = [];
    this.pet_gains = [];
    this.pet_cures = false;
    this.pet_watch = false;
    // `gain_max` without the pet's part
    this.self_gain = 0.0;
    // `player_only`: never chosen by the person
    this.player_only = false;
  }
}

// Godot 的 Array `<`（[float, int] 按项比）。
const _arrLess = (a, b) => {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] < b[i]) return true;
    if (b[i] < a[i]) return false;
  }
  return a.length < b.length;
};

// GDScript 的 `t in arr`（元素是字符串、数字）
const _in = (arr, v) => (Array.isArray(arr) ? gd.has(arr, v) : Array.prototype.includes.call(arr, v));

export class AutonomySystem {
  static Info = Info;

  static _B_GATED = _B_GATED;
  static _B_OBJECT = _B_OBJECT;
  static _B_WORK = _B_WORK;
  static _B_REQ = _B_REQ;
  static _B_TEND = _B_TEND;
  static _B_PET = _B_PET;
  static _B_MOOD = _B_MOOD;
  static _B_KIND = _B_KIND;
  static _B_CONSUMES = _B_CONSUMES;
  static _B_NEEDS = _B_NEEDS;
  static _B_CLEANS = _B_CLEANS;

  static _F_TAGS = _F_TAGS;
  static _F_HOURS = _F_HOURS;
  static _F_NOWHERE = _F_NOWHERE;
  static _F_OFF = _F_OFF;

  static TARGET_PERSON = TARGET_PERSON;
  static TARGET_DISH = TARGET_DISH;
  static TARGET_PET = TARGET_PET;
  static TARGET_PATIENT = TARGET_PATIENT;

  // rf^((memory - k) / memory) for k = 0 .. memory - 1, worked out once per (memory, rf).
  static _powers_memory = -1;
  static _powers_rf = -1.0;
  static _powers = [];

  // The gain `_tend_target` found for its pick (read right after the call).
  static _tend_gain = 0.0;

  static step(world, dt) {
    for (const p of world.people) {
      if (!p.alive || p.thanks_until > world.now) {
        continue;  // someone thanking the player pauses whatever they were doing
      }
      if (!gd.is_empty(p.current)) {
        AutonomySystem._progress(world, p, dt);
      } else if (p.stage(world.pack) !== 'baby' || AutonomySystem._stage_table(world.pack, 'baby').length !== 0) {
        AutonomySystem._choose(world, p);  // babies only in a pack that gives them things to do
      }
    }
  }

  // The pack's actions as `Info`, in pack order, built on first use and kept on the pack.
  static _table(pack) {
    if (pack.autonomy_table.length === gd.size(pack.actions) && pack.autonomy_table.length !== 0) {
      return pack.autonomy_table;
    }
    const out = [];
    const avoid_tag = AutonomySystem._avoid_tag(pack);
    const obj_ix = {};  // object type -> index, in order of first use
    const need_ix = {};  // need id -> index, in pack order
    for (const n of Object.keys(pack.needs)) {
      need_ix[gd.str(n)] = gd.size(need_ix);
    }
    for (const id of Object.keys(pack.actions)) {
      const a = pack.actions[id];
      const i = new Info();
      i.idx = out.length;
      i.id = gd.str(id);
      i.stages = a['stages'];
      i.object = gd.str(a['object']);
      const work = a['work'];
      i.has_work = !gd.is_empty(work);
      i.track = gd.str(gd.get(work, 'track', ''));
      i.requires = a['requires'];
      i.has_requires = !gd.is_empty(i.requires);
      i.kind = AutonomySystem.target_kind(a);
      i.consumes = a['consumes'];
      i.has_consumes = !gd.is_empty(i.consumes);
      i.base = gd.float(gd.get(a, 'base', 0));
      for (const n of Object.keys(a['needs'])) {
        i.need_ids.push(gd.str(n));
        // Scored by what the person would get doing it of their own accord.
        i.need_gains.push(gd.maxf(gd.float(a['needs'][n]), 0.0) * AutonomySystem.self_factor(a, gd.str(n)));
      }
      i.player_only = gd.truthy(gd.get(a, 'player_only', false));
      i.tags = gd.get(a, 'tags', []);
      i.hours = gd.get(a, 'hours', []);
      i.has_hours = i.hours.length !== 0;
      if (i.has_hours) {
        i.hour_from = gd.float(i.hours[0]);
        i.hour_to = gd.float(i.hours[1]);
        i.hours_wrap = i.hour_from > i.hour_to;
      }
      i.slow_in_hours = gd.truthy(gd.get(a, 'slow', false)) && i.has_hours;
      i.rooms = gd.get(a, 'rooms', []);
      i.has_rooms = i.rooms.length !== 0;
      i.story = gd.str(gd.get(a, 'completes_story', ''));
      i.has_story = i.story !== '';
      i.place_kind = WeatherSystem.place_kind(pack, a);
      i.cleans = gd.str(a['cleans']);
      if (i.object !== '') {
        if (!gd.has(obj_ix, i.object)) {
          obj_ix[i.object] = gd.size(obj_ix);
        }
        i.obj_ix = obj_ix[i.object];
      }
      for (const n of i.need_ids) {
        i.need_ix.push(gd.get(need_ix, n, -1));
      }
      const nb = gd.get(i.requires, 'need_below');
      if (gd.size(i.requires) === 1 && gd.isDict(nb)) {
        i.req_fast = true;
        for (const n of Object.keys(nb)) {
          i.req_ix.push(gd.get(need_ix, gd.str(n), -1));
          i.req_below.push(gd.float(nb[n]));
        }
      }
      i.serves = gd.str(gd.get(a, 'serves', ''));
      i.has_serves = i.serves !== '';
      i.mourns = gd.truthy(gd.get(a, 'mourns', false));
      i.fests = gd.get(a, 'festivals', []);
      i.has_fests = i.fests.length !== 0;
      i.gated = i.slow_in_hours || i.has_story || i.has_serves || i.mourns;
      i.mood_req = gd.has(i.requires, 'mood');
      i.mood = gd.str(gd.get(i.requires, 'mood', ''));
      const tends = gd.get(a, 'tends', {});
      for (const n of Object.keys(tends)) {
        i.tend_ids.push(gd.str(n));
        i.tend_gains.push(gd.maxf(gd.float(tends[n]), 0.0));
      }
      i.avoid = avoid_tag !== '' && _in(i.tags, avoid_tag);
      i.tend = i.tend_ids.length !== 0;
      const pt = gd.get(a, 'pet');
      if (gd.isDict(pt) && !gd.is_empty(pt)) {
        i.pet = true;
        i.pet_kinds = gd.get(pt, 'kinds', []);
        i.pet_cures = gd.truthy(gd.get(pt, 'cures', false));
        i.pet_watch = gd.truthy(gd.get(pt, 'watch', false));
        const pn = gd.get(pt, 'needs', {});
        for (const n of Object.keys(pn)) {
          i.pet_ids.push(gd.str(n));
          i.pet_gains.push(gd.maxf(gd.float(pn[n]), 0.0));
          i.gain_max += gd.maxf(gd.float(pn[n]), 0.0);
        }
        if (i.pet_cures) {
          i.gain_max += PetSystem._num(PetSystem.cfg(pack), 'cure_gain', 50.0);
        }
      }
      for (const g of i.need_gains) {
        i.gain_max += g;
        i.self_gain += g;
      }
      for (const g of i.tend_gains) {
        i.gain_max += g;
      }
      i.has_object = i.object !== '';
      if (i.has_object) {
        i.capacity = gd.int(gd.get(gd.get(pack.object_types, i.object, {}), 'capacity', 1));
      }
      i.has_kind = i.kind !== '';
      if (gd.has(i.requires, 'pregnant')) {
        i.preg = gd.truthy(i.requires['pregnant']) ? 1 : 0;
      }
      out.push(i);
    }
    pack.autonomy_table = out;
    pack.autonomy_obj_types = obj_ix;
    pack.autonomy_need_ids = Object.keys(need_ix);
    pack.autonomy_by_stage = {};
    pack.autonomy_by_stage_track = {};
    pack.autonomy_flags = {};
    pack.autonomy_index = {};
    for (const i of out) {
      pack.autonomy_index[i.id] = i.idx;
    }
    pack.autonomy_whole_hours = out.every(i =>
      !i.has_hours || (i.hour_from === Math.floor(i.hour_from) && i.hour_to === Math.floor(i.hour_to)));
    const bits = [];  // PackedInt32Array
    const bases = [];  // PackedFloat64Array
    const gmax = [];  // PackedFloat64Array
    const oixs = [];  // PackedInt32Array
    const capas = [];  // PackedInt32Array
    for (const i of out) {
      bits.push((i.gated ? _B_GATED : 0) | (i.has_object ? _B_OBJECT : 0)
        | (i.has_work ? _B_WORK : 0) | (i.has_requires ? _B_REQ : 0)
        | (i.tend ? _B_TEND : 0) | (i.pet ? _B_PET : 0) | (i.mood_req ? _B_MOOD : 0)
        | (i.has_kind ? _B_KIND : 0) | (i.has_consumes ? _B_CONSUMES : 0)
        | (i.need_ix.length !== 0 ? _B_NEEDS : 0) | (i.cleans !== '' ? _B_CLEANS : 0));
      bases.push(i.base);
      gmax.push(i.gain_max);
      oixs.push(i.obj_ix);
      capas.push(i.capacity);
    }
    pack.autonomy_soa = [bits, bases, gmax, oixs, capas];
    return out;
  }

  // By object type index (`Info.obj_ix`): the uids of the world's objects of that type, in
  // `objects` order. Kept on the world while the objects list is the same array with the same
  // size and last uid.
  static _objects_by_type(world) {
    const objs = world.objects;
    const n = objs.length;
    const last = n > 0 ? gd.int(objs[n - 1].uid) : -1;
    const c = world._by_type_ctx;
    if (c.length !== 0 && c[0] === objs && c[1] === n && c[2] === last) {
      return c[3];
    }
    const ixs = world.pack.autonomy_obj_types;
    const out = [];
    for (let k = 0; k < gd.size(ixs); k++) {
      out.push([]);
    }
    for (const o of objs) {
      const ix = gd.get(ixs, o.type);
      if (ix !== null) {
        out[ix].push(o.uid);
      }
    }
    world._by_type_ctx = [objs, n, last, out];
    return out;
  }

  // "likes|dislikes|" of `p`, kept on the person until either list is replaced.
  static _person_key(p) {
    if (!(p._key_likes === p.likes && p._key_dislikes === p.dislikes)) {
      p._key_likes = p.likes;
      p._key_dislikes = p.dislikes;
      p._key = gd.format('%s|%s|', [p.likes, p.dislikes]);
    }
    return p._key;
  }

  // "hour|rooms built|season|weather|wet" for `_flags`, kept on the world while none of them
  // has changed.
  static _world_key(world, hour) {
    const pack = world.pack;
    const hkey = pack.autonomy_whole_hours ? Math.trunc(hour) : hour;
    const wet = WeatherSystem.wet(world);
    // The season as `WeatherSystem.season_at` finds it: its list and position (-1: seasons off).
    const seasons = pack.cfg('seasons');
    let list = null;
    let pos = -1;
    if (gd.isDict(seasons) && !gd.is_empty(seasons)) {
      list = seasons['list'];
      const year = gd.float(pack.cfg('hours_per_year')) * 3600.0;
      const len = year / list.length;
      pos = gd.clampi(Math.trunc(gd.fposmod(world.now, year) / len), 0, list.length - 1);
    }
    const c = world._flags_ctx;
    if (c.length === 0 || c[0] !== hkey || c[1] !== world.rooms_built || c[2] !== world.rooms_built.length
        || c[3] !== world.weather || c[4] !== wet || c[5] !== pos || c[6] !== list) {
      // hkey 不是整点时在 Godot 里是 float（写成 7.5 / 7.0 这样）
      const key = gd.format('%s|%s|%s', [pack.autonomy_whole_hours ? hkey : gd.F(hkey), world.rooms_built, WeatherSystem.key(world)]);
      world._flags_ctx = [hkey, world.rooms_built, world.rooms_built.length, world.weather, wet, pos, list, key];
      return key;
    }
    return c[7];
  }

  // Per action of `_table` (by `Info.idx`), the `_F_*` bits for someone with these likes and
  // dislikes at this hour in a house with these rooms built, in this season and weather, and
  // the weather's score factor. Returns [flags, factors, cache for `_live` and `_live_by_cap`,
  // score caps, plain scores] and, once `_live_by_cap` has worked it out, the order of the
  // actions by their caps.
  static _flags(world, p, hour) {
    const pack = world.pack;
    const table = AutonomySystem._table(pack);
    const key = AutonomySystem._person_key(p) + AutonomySystem._world_key(world, hour);
    const f = gd.get(pack.autonomy_flags, key);
    if (f !== null) {
      return f;
    }
    // The parts that do not depend on the person are worked out once for everyone here and
    // now, those that only depend on the likes once per person.
    const wkey = '@' + AutonomySystem._world_key(world, hour);
    let wp = gd.get(pack.autonomy_flags, wkey);
    if (wp === null) {
      wp = AutonomySystem._world_flags(world, table, hour);
      pack.autonomy_flags[wkey] = wp;
    }
    const pkey = '~' + AutonomySystem._person_key(p);
    let pp = gd.get(pack.autonomy_flags, pkey);
    if (pp === null) {
      pp = AutonomySystem._person_flags(p, table);
      pack.autonomy_flags[pkey] = pp;
    }
    const wbits = wp[0];
    const factors = wp[1];
    const pbits = pp[0];
    const pm = pp[1];
    const out = new Uint8Array(table.length);  // PackedByteArray
    const mult = new Float64Array(table.length);  // PackedFloat64Array
    for (let k = 0; k < table.length; k++) {
      const b = wbits[k] | pbits[k];
      out[k] = b;
      let m = pm[k];
      if (b & _F_HOURS) {
        m *= 0.1;
      }
      mult[k] = m * factors[k];
    }
    // For a plain action the score before habits, damping and low mood, worked out as
    // `candidates` does.
    const kb = pack.autonomy_soa[0];
    const plain = new Float64Array(table.length);
    for (const i of table) {
      const k = i.idx;
      if ((kb[k] & ~_B_OBJECT) !== 0) {
        continue;
      }
      let sc = i.base + 0.0;
      const b = out[k];
      if (b & _F_TAGS) {
        for (const t of i.tags) {
          if (_in(p.likes, t)) {
            sc *= 1.5;
          }
          if (_in(p.dislikes, t)) {
            sc *= 0.5;
          }
        }
      }
      if (b & _F_HOURS) {
        sc *= 0.1;
      }
      if (factors[k] !== 1.0) {
        sc *= factors[k];
      }
      plain[k] = sc;
    }
    if (gd.size(pack.autonomy_flags) > 4096) {
      pack.autonomy_flags = {};
    }
    const both = [out, factors, {}, mult, plain];  // the third: stage-track key -> `_live` list
    pack.autonomy_flags[key] = both;
    return both;
  }

  // `_flags`' bits and weather factors that hold for everyone here and now: [bits, factors].
  static _world_flags(world, table, hour) {
    const pack = world.pack;
    const built = world.built_set();
    const out = new Uint8Array(table.length);
    const factors = AutonomySystem._weather_factors(world, table);
    for (const i of table) {
      let b = 0;
      if (i.has_hours && !AutonomySystem._in_hours(hour, i.hours)) {
        b |= _F_HOURS;
      }
      if (!i.has_object && i.has_rooms) {
        let somewhere = false;
        for (const r of i.rooms) {
          if (gd.has(built, r)) {
            somewhere = true;
            break;
          }
        }
        if (!somewhere) {
          b |= _F_NOWHERE;
        }
      }
      if (factors[i.idx] === 0.0) {
        b |= _F_OFF;
      }
      out[i.idx] = b;
    }
    return [out, factors];
  }

  // Per action of `_table`, `WeatherSystem.factor_for` in this season and weather and with the
  // ground as wet as it is (all 1.0 with seasons off), kept on the pack by `WeatherSystem.key`.
  static _weather_factors(world, table) {
    const pack = world.pack;
    const key = '%' + WeatherSystem.key(world);
    const f = gd.get(pack.autonomy_flags, key);
    if (f !== null) {
      return f;
    }
    const factors = new Float64Array(table.length);
    factors.fill(1.0);
    if (WeatherSystem.enabled(pack)) {
      const season = WeatherSystem.season_at(pack, world.now);
      const wx = WeatherSystem.weather_entry(pack, world.weather);
      const is_wet = WeatherSystem.wet(world);
      for (const i of table) {
        factors[i.idx] = WeatherSystem.factor_for(pack, pack.actions[i.id], i.place_kind, season, wx, is_wet);
      }
    }
    pack.autonomy_flags[key] = factors;
    return factors;
  }

  // `_flags`' bits and score factors from `p`'s likes and dislikes: [bits, factors].
  static _person_flags(p, table) {
    const out = new Uint8Array(table.length);
    const mult = new Float64Array(table.length);
    for (const i of table) {
      let m = 1.0;
      for (const t of i.tags) {
        if (_in(p.likes, t) || _in(p.dislikes, t)) {
          out[i.idx] = _F_TAGS;
        }
        if (_in(p.likes, t)) {
          m *= 1.5;
        }
        if (_in(p.dislikes, t)) {
          m *= 0.5;
        }
      }
      mult[i.idx] = m;
    }
    return [out, mult];
  }

  // The births `avoid_tag` of the pack ("" for none).
  static _avoid_tag(pack) {
    const b = pack.cfg('births');
    return gd.isDict(b) ? gd.str(gd.get(b, 'avoid_tag', '')) : '';
  }

  // `_table` cut down to the actions open to `stage`, in pack order.
  static _stage_table(pack, stage) {
    const all = AutonomySystem._table(pack);
    if (!gd.has(pack.autonomy_by_stage, stage)) {
      pack.autonomy_by_stage[stage] = all.filter(i => _in(i.stages, stage));
    }
    return pack.autonomy_by_stage[stage];
  }

  // `_stage_table` without the work actions of livelihoods other than `track`, in pack order
  // (and the mood / pregnancy / baby / pet tests: see the .gd).
  static _stage_track_table(pack, stage, track, mood = '', pregnant = false, babies = false, pets = '') {
    let key = stage + '|' + track + '|' + mood;
    if (pregnant) {
      key += '|p';
    }
    if (babies) {
      key += '|b';
    }
    if (pets !== '') {
      key += '|q' + pets;
    }
    let t = gd.get(pack.autonomy_by_stage_track, key);
    if (t === null) {
      t = AutonomySystem._stage_table(pack, stage).filter(i =>
        AutonomySystem._open_to(i, track, mood, pregnant, babies) && (!i.pet || AutonomySystem._pet_fits(i, pets)));
      pack.autonomy_by_stage_track[key] = t;
    }
    return t;
  }

  // `_stage_track_table`'s tests but the one for pets.
  static _open_to(i, track, mood, pregnant, babies) {
    return (!i.has_work || i.track === track) && (!i.mood_req || i.mood === mood)
      && !(pregnant && i.avoid) && (i.preg < 0 || (i.preg === 1) === pregnant)
      && (babies || !i.tend) && !i.player_only;
  }

  // By `Info.idx`, 1 for the care actions `_pet_fits` lets through with the pets at home as
  // `key` lists them (0 for all other actions), kept on the pack.
  static _pet_mask(pack, key) {
    const k = '!' + key;
    let m = gd.get(pack.autonomy_by_stage_track, k);
    if (m === null) {
      const table = AutonomySystem._table(pack);
      m = new Uint8Array(table.length);
      for (const i of table) {
        if (i.pet && AutonomySystem._pet_fits(i, key)) {
          m[i.idx] = 1;
        }
      }
      pack.autonomy_by_stage_track[k] = m;
    }
    return m;
  }

  // Whether a care action suits the pets at home as `PetSystem.home_key` lists them.
  static _pet_fits(i, key) {
    if (key === '') {
      return false;
    }
    if (i.pet_watch) {
      for (const k of i.pet_kinds) {
        if (key.includes(',' + gd.str(k) + ',')) {
          return true;
        }
      }
      return false;
    }
    if (i.pet_cures) {
      return key.includes('!');
    }
    for (const n of i.pet_ids) {
      if (i.pet_kinds.length === 0) {
        if (key.includes('.' + n + ',')) {
          return true;
        }
      } else {
        for (const k of i.pet_kinds) {
          if (key.includes(',' + gd.str(k) + '.' + n + ',')) {
            return true;
          }
        }
      }
    }
    return false;
  }

  // `_stage_track_table` without the actions `_flags` rules out here and now and those of
  // festivals other than `fest`, kept with those flags.
  static _live(pack, flagged, stage, track, mood, pregnant, babies, pets = '', fest = '') {
    const key = stage + '|' + track + '|' + mood + (pregnant ? '|p' : '') + (babies ? '|b' : '') + (pets !== '' ? '|q' + pets : '')
      + (fest !== '' ? '|f' + fest : '');
    const cache = flagged[2];
    let t = gd.get(cache, key);
    if (t === null) {
      const flags = flagged[0];
      t = AutonomySystem._stage_track_table(pack, stage, track, mood, pregnant, babies, pets).filter(i =>
        (flags[i.idx] & (_F_NOWHERE | _F_OFF)) === 0 && (!i.has_fests || _in(i.fests, fest)));
      cache[key] = t;
    }
    return t;
  }

  // The actions `_flags` leaves possible here and now and `_open_to` lets through, ordered by
  // the most each could score for this person, highest first: [`Info.idx` of each, bounds],
  // where bounds[k] is the highest of those from position k on.
  static _live_by_cap(pack, flagged, stage, track, mood, pregnant, babies, fest = '') {
    const key = '^' + stage + '|' + track + '|' + mood + (pregnant ? '|p' : '') + (babies ? '|b' : '')
      + (fest !== '' ? '|f' + fest : '');
    const cache = flagged[2];
    let t = gd.get(cache, key);
    if (t !== null) {
      return t;
    }
    const table = AutonomySystem._table(pack);
    const flags = flagged[0];
    const mult = flagged[3];
    if (flagged.length < 6) {
      const keyed = [];
      for (const i of table) {
        if ((flags[i.idx] & (_F_NOWHERE | _F_OFF)) === 0) {
          keyed.push([-(i.base + i.gain_max) * mult[i.idx], i.idx]);
        }
      }
      gd.gdSort(keyed, _arrLess);
      const order = [];  // PackedInt32Array
      for (const e of keyed) {
        order.push(e[1]);
      }
      flagged.push(order);
    }
    const by = [];  // PackedInt32Array
    for (const ix of flagged[5]) {
      const i = table[ix];
      if (_in(i.stages, stage) && AutonomySystem._open_to(i, track, mood, pregnant, babies) && (!i.has_fests || _in(i.fests, fest))) {
        by.push(ix);
      }
    }
    const bounds = new Float64Array(by.length);
    let hi = -Infinity;
    for (let k = by.length - 1; k > -1; k--) {
      const i = table[by[k]];
      hi = gd.maxf(hi, (i.base + i.gain_max) * mult[i.idx]);
      bounds[k] = hi;
    }
    t = [by, bounds];
    cache[key] = t;
    return t;
  }

  // Everything `p` could start right now, scored. Order is stable (pack action order).
  // `pool` > 0: only the `pool` best, best first, ties in pack order.
  static candidates(world, p, pool = 0) {
    const out = [];
    if (!p.alive) {
      return out;
    }
    const pack = world.pack;
    const stage = p.stage(pack);
    const hour = world.local_hour();
    // The damping by `Info.idx` (1.0: none): `_repeat_damping`, written straight into the array.
    const table = AutonomySystem._table(pack);
    const dmp = new Float64Array(table.length);
    dmp.fill(1.0);
    const memory = gd.int(pack.cfg('repeat_memory'));
    const rf = gd.float(pack.cfg('repeat_factor'));
    if (memory === 1) {
      const ix = gd.get(pack.autonomy_index, p.last_action);
      if (ix !== null) {
        dmp[ix] = rf;
      }
    } else {
      const powers = AutonomySystem._damp_powers(memory, rf);
      const seen = [];  // the indexes set so far: an action counts where first found
      const kn = gd.mini(memory, p.recent_actions.length);
      for (let k = 0; k < kn; k++) {
        const ix = gd.get(pack.autonomy_index, p.recent_actions[k]);
        if (ix !== null && !seen.includes(ix)) {
          seen.push(ix);
          dmp[ix] = powers[k];
        }
      }
    }
    // A wish to do something pulls the wished actions up for the one who holds it.
    let wish_lift = 1.0;
    if (!gd.is_empty(p.wish)) {
      const wished = WishSystem.wished_actions(world, p);
      if (!gd.is_empty(wished)) {
        const wf = gd.float(pack.cfg('wish_do_factor'));
        for (const id of wished) {
          const wix = gd.get(pack.autonomy_index, id);
          if (wix !== null) {
            dmp[wix] *= wf;
            wish_lift = gd.maxf(wish_lift, wf);
          }
        }
      }
    }
    // An ask holds back what would deal with it while it waits for the player, and pulls it up
    // once they deal with it themselves (folded in like a wish).
    if (!gd.is_empty(p.ask)) {
      const af = AskSystem.fix_factor(pack, p);
      for (const aix of AskSystem.fixers(pack, gd.str(p.ask['id']))) {
        dmp[aix] *= af;
      }
      wish_lift = gd.maxf(wish_lift, af);
    }
    const low = p.mood === 'depressed' ? gd.float(pack.cfg('mood_depressed_factor')) : 1.0;
    const needs = p.needs;
    const habits = p.habits;
    const any_habits = !gd.is_empty(habits);
    const likes = p.likes;
    const dislikes = p.dislikes;
    const pregnant = p.pregnant_until > 0;
    const track = p.track;
    // By `Info.obj_ix`: the first object of that type free for `p` (-1: none, -2: not looked
    // up yet), and the uids of that type's objects in `objects` order.
    const free = new Int32Array(gd.size(pack.autonomy_obj_types));
    free.fill(-2);
    const by_type = AutonomySystem._objects_by_type(world);
    const users = {};  // int 键：object uid -> people other than `p` using it (filled on first need)
    // `p`'s needs by the pack's need index (`has` 0 where `p` lacks that need).
    const need_ids = pack.autonomy_need_ids;
    const nv_of = new Float64Array(need_ids.length);
    const has = new Uint8Array(need_ids.length);
    for (let k = 0; k < need_ids.length; k++) {
      const v = gd.get(needs, need_ids[k]);
      if (v !== null) {
        nv_of[k] = gd.float(v);
        has[k] = 1;
      }
    }
    const mess_present = {};  // mess type -> true, filled on first need
    let mess_seen = false;
    const flagged = AutonomySystem._flags(world, p, hour);
    const flags = flagged[0];
    const wfs = flagged[1];
    const caps = flagged[3];
    const plain = flagged[4];
    const top_s = [];  // with `pool`: the best scores so far, best first (PackedFloat64Array)
    const top_i = [];  // `Info.idx`, object uid and target uid for each of `top_s`
    const top_o = [];
    const top_t = [];
    // The cheap yes/no tests come first; only what passes them is scored.
    const pets_home = !gd.is_empty(world.pets) ? PetSystem.home_key(world) : '';
    let pet_room = null;  // pet need id -> the most any pet at home lacks of it (filled on first need)
    // The festival on: its actions join the live list, and its boost (if any) by `Info.idx`.
    const fest = !gd.is_empty(pack.festivals) ? FestivalSystem.id_at(pack, world.now, world.utc_offset) : '';
    const fb = FestivalSystem.boosts(pack, fest);
    const has_fb = fb.length !== 0;
    let live = [];  // `Info.idx` of the actions to look at, in that order
    let bounds = [];
    let pet_ok = [];  // with a pool: `_pet_mask` for the pets at home
    let bmul = 1.000001;  // how far habits, low mood and damping can lift a score past its bound
    const any_babies = world.babies().length !== 0;
    if (pool > 0) {
      const lb = AutonomySystem._live_by_cap(pack, flagged, stage, p.track, p.mood, pregnant, any_babies, fest);
      live = lb[0];
      bounds = lb[1];
      pet_ok = AutonomySystem._pet_mask(pack, pets_home);
      for (const h of Object.values(habits)) {
        bmul = gd.maxf(bmul, 1.000001 * gd.float(h));
      }
      bmul *= gd.maxf(low, 1.0) * gd.maxf(gd.float(pack.cfg('repeat_factor')), 1.0) * wish_lift;
      if (has_fb) {
        bmul *= FestivalSystem.max_boost(pack, fest);
      }
    } else {
      for (const i of AutonomySystem._live(pack, flagged, stage, p.track, p.mood, pregnant, any_babies, pets_home, fest)) {
        live.push(i.idx);
      }
    }
    const soa = pack.autonomy_soa;
    const kb = soa[0];
    const bases = soa[1];
    const gmax = soa[2];  // eslint-disable-line no-unused-vars
    const oixs = soa[3];
    const capas = soa[4];
    // Once the pool is full: its worst score and that entry's `Info.idx`.
    let full = false;
    let worst = 0.0;
    let worst_i = 0;
    let li = -1;
    for (const ix of live) {
      li += 1;
      const kbits = kb[ix];
      if (pool > 0) {
        if (full && bounds[li] * bmul <= worst) {
          break;
        }
        if ((kbits & _B_PET) && pet_ok[ix] === 0) {
          continue;
        }
      }
      if (pool > 0 && (kbits & ~_B_OBJECT) === 0 && !any_habits) {
        // A plain action: its score is `plain` damped, and it needs a free object if it names one.
        let ps = plain[ix];
        const pdv = dmp[ix];
        if (pdv !== 1.0) {
          ps *= pdv;
        }
        if (has_fb) {
          ps *= fb[ix];
        }
        if (low !== 1.0) {
          ps *= low;
        }
        if (ps <= 0.0) {
          continue;
        }
        if (full && (ps < worst || (ps === worst && ix > worst_i))) {
          continue;
        }
        let puid = -1;
        if (kbits & _B_OBJECT) {
          const poix = oixs[ix];
          puid = free[poix];
          if (puid === -2) {
            if (gd.is_empty(users)) {
              users[-1] = 0;
              for (const q of world.people) {
                if (q !== p && q.alive && !gd.is_empty(q.current)) {
                  const ou = gd.int(gd.get(q.current, 'object_uid', -1));
                  users[ou] = gd.int(gd.get(users, ou, 0)) + 1;
                }
              }
            }
            puid = -1;  // `_first_unoccupied`, written out
            const capacity = capas[ix];
            for (const ouid of by_type[poix]) {
              if (gd.int(gd.get(users, ouid, 0)) < capacity) {
                puid = ouid;
                break;
              }
            }
            free[poix] = puid;
          }
          if (puid < 0) {
            continue;
          }
        }
        let pj = top_s.length;
        while (pj > 0 && (ps > top_s[pj - 1] || (ps === top_s[pj - 1] && ix < top_i[pj - 1]))) {
          pj -= 1;
        }
        top_s.splice(pj, 0, ps);
        top_i.splice(pj, 0, ix);
        top_o.splice(pj, 0, puid);
        top_t.splice(pj, 0, -1);
        if (top_s.length > pool) {
          top_s.length = pool;
          top_i.length = pool;
          top_o.length = pool;
          top_t.length = pool;
        }
        if (top_s.length === pool) {
          full = true;
          worst = top_s[pool - 1];
          worst_i = top_i[pool - 1];
        }
        continue;
      }
      const i = table[ix];
      if (kbits & _B_GATED) {
        if (i.slow_in_hours && !AutonomySystem._in_hours(hour, i.hours)) {
          continue;
        }
        if (i.has_story && !StorySystem.finale_open(world, i.story)) {
          continue;
        }
        if (i.has_serves && !DishSystem.may_serve(world, i.serves)) {
          continue;
        }
        if (i.mourns && !FamilySystem.has_dead(world)) {
          continue;
        }
      }
      const fl = flags[ix];
      if (fl & (_F_NOWHERE | _F_OFF)) {
        continue;
      }
      if (full && (kbits & _B_PET)) {
        // Its score can be at most this: when that cannot beat the pool, the action is passed
        // over as the full scoring would.
        if (pet_room === null) {
          pet_room = PetSystem.room_now(world);
        }
        const gm = i.self_gain + PetSystem.gain_bound(world, i.pet_ids, i.pet_gains, i.pet_cures, pet_room);
        let cap = (bases[ix] + gm) * caps[ix];
        if (any_habits) {
          cap *= gd.float(gd.get(habits, i.id, 1.0));
        }
        if (low > 1.0 && !(kbits & _B_MOOD)) {
          cap *= low;
        }
        if (cap * wish_lift * (has_fb ? fb[ix] : 1.0) * 1.000001 <= worst) {
          continue;
        }
      }
      if ((kbits & _B_WORK) && i.track !== track) {
        continue;
      }
      if (kbits & _B_REQ) {
        if (i.req_fast) {  // `_requires_ok` for need_below alone, written out
          let below_ok = true;
          const req_ix = i.req_ix;
          const req_below = i.req_below;
          for (let k = 0; k < req_ix.length; k++) {
            const nx = req_ix[k];
            if ((nx >= 0 && has[nx] === 1 ? nv_of[nx] : 100.0) >= req_below[k]) {
              below_ok = false;
              break;
            }
          }
          if (!below_ok) {
            continue;
          }
        } else if (!AutonomySystem._requires_ok(p, i.requires)) {
          continue;
        }
      }
      if ((kbits & _B_CLEANS) && !(kbits & (_B_TEND | _B_PET))) {
        if (!mess_seen) {
          mess_seen = true;
          for (const m of world.messes) {
            mess_present[m.type] = true;
          }
        }
        if (!gd.has(mess_present, i.cleans)) {
          continue;  // nothing of that kind to clean (`MessSystem.first_free` gives -1)
        }
      }
      let uid = -1;
      if (kbits & _B_OBJECT) {
        const oix = i.obj_ix;
        let fu = free[oix];
        if (fu === -2) {
          if (gd.is_empty(users)) {
            users[-1] = 0;
            for (const q of world.people) {
              if (q !== p && q.alive && !gd.is_empty(q.current)) {
                const ou = gd.int(gd.get(q.current, 'object_uid', -1));
                users[ou] = gd.int(gd.get(users, ou, 0)) + 1;
              }
            }
          }
          fu = -1;  // `_first_unoccupied`, written out
          const capacity = i.capacity;
          for (const ouid of by_type[oix]) {
            if (gd.int(gd.get(users, ouid, 0)) < capacity) {
              fu = ouid;
              break;
            }
          }
          free[oix] = fu;
        }
        uid = fu;
        if (uid < 0) {
          continue;
        }
      }
      // The score: `_score`'s arithmetic in the same order, written out here.
      let gain = 0.0;
      let target = -1;
      if (kbits & _B_TEND) {
        // Caring for a baby scores by what the baby lacks, not by the carer's own needs.
        target = AutonomySystem._tend_target(world, i.tend_ids, i.tend_gains, p);
        if (target < 0) {
          continue;
        }
        gain = AutonomySystem._tend_gain;
      } else if ((kbits & _B_PET) && !i.pet_watch) {
        target = PetSystem.best_target(world, i.pet_kinds, i.pet_ids, i.pet_gains, i.pet_cures, p);
        if (target < 0) {
          continue;
        }
        gain = PetSystem.target_gain;
      }
      if (kbits & _B_NEEDS) {
        const need_ix = i.need_ix;
        const need_gains = i.need_gains;
        for (let k = 0; k < need_ix.length; k++) {
          const nx = need_ix[k];
          if (nx >= 0 && has[nx] === 1) {
            const room = 100.0 - nv_of[nx];
            gain += gd.minf(need_gains[k], room) * room / 100.0;
          }
        }
      }
      let s = bases[ix] + gain;
      if (any_habits) {  // x1.0 for an action without a habit changes nothing
        s *= gd.float(gd.get(habits, i.id, 1.0));
      }
      if (fl !== 0) {
        if (fl & _F_TAGS) {
          for (const t of i.tags) {
            if (_in(likes, t)) {
              s *= 1.5;
            }
            if (_in(dislikes, t)) {
              s *= 0.5;
            }
          }
        }
        if (fl & _F_HOURS) {
          s *= 0.1;
        }
      }
      const wfv = wfs[ix];
      if (wfv !== 1.0) {
        s *= wfv;
      }
      if (has_fb && fb[ix] !== 1.0) {
        s *= fb[ix];
      }
      const dv = dmp[ix];
      if (dv !== 1.0) {
        s *= dv;
      }
      if (low !== 1.0 && !(kbits & _B_MOOD)) {
        s *= low;
      }
      if (s <= 0.0) {
        continue;
      }
      if (full && (s < worst || (s === worst && ix > worst_i))) {
        continue;  // would not make the pool whatever the tests below say
      }
      if ((kbits & _B_KIND) && !(kbits & (_B_TEND | _B_PET))) {
        target = AutonomySystem._first_free_target(world, pack.actions[i.id], p);
        if (target < 0) {
          continue;
        }
      }
      if (kbits & _B_CONSUMES) {
        let ok = true;
        for (const item of Object.keys(i.consumes)) {
          if (gd.int(gd.get(world.stock, item, 0)) < gd.int(i.consumes[item])) {
            ok = false;
            break;
          }
        }
        if (!ok) {
          continue;
        }
      }
      if (pool <= 0) {
        out.push({ action: i.id, object_uid: uid, target_uid: target, score: s });
        continue;
      }
      let j = top_s.length;
      while (j > 0 && (s > top_s[j - 1] || (s === top_s[j - 1] && ix < top_i[j - 1]))) {
        j -= 1;
      }
      top_s.splice(j, 0, s);
      top_i.splice(j, 0, ix);
      top_o.splice(j, 0, uid);
      top_t.splice(j, 0, target);
      if (top_s.length > pool) {
        top_s.length = pool;
        top_i.length = pool;
        top_o.length = pool;
        top_t.length = pool;
      }
      if (top_s.length === pool) {
        full = true;
        worst = top_s[pool - 1];
        worst_i = top_i[pool - 1];
      }
    }
    for (let k = 0; k < top_s.length; k++) {
      out.push({ action: table[top_i[k]].id, object_uid: top_o[k], target_uid: top_t[k], score: top_s[k] });
    }
    return out;
  }

  // `_free_object` for any object of `type`, with the other users per object counted once.
  // `uids` are the objects of that type in `world.objects` order (null: none).
  static _first_unoccupied(pack, type, uids, users) {
    if (uids === null || uids === undefined) {
      return -1;
    }
    const capacity = gd.int(gd.get(gd.get(pack.object_types, type, {}), 'capacity', 1));
    for (const uid of uids) {
      if (gd.int(gd.get(users, uid, 0)) < capacity) {
        return uid;
      }
    }
    return -1;
  }

  // action id -> the factor `_score` damps a recent repeat by.
  static _repeat_damping(p, memory, rf) {
    const out = {};
    if (memory === 1) {
      out[p.last_action] = rf;
      return out;
    }
    const powers = AutonomySystem._damp_powers(memory, rf);
    const kn = gd.mini(memory, p.recent_actions.length);
    for (let k = 0; k < kn; k++) {
      const id = p.recent_actions[k];
      if (!gd.has(out, id)) {
        out[id] = powers[k];
      }
    }
    return out;
  }

  static _damp_powers(memory, rf) {
    if (memory !== AutonomySystem._powers_memory || rf !== AutonomySystem._powers_rf) {
      AutonomySystem._powers = [];
      for (let k = 0; k < memory; k++) {
        // TODO(翻译): Godot 的 pow 走 C 库 pow，V8 的 Math.pow 不保证和它末位一致（repeat_memory != 1 时才用到）。
        AutonomySystem._powers.push(Math.pow(rf, (memory - k) / memory));
      }
      AutonomySystem._powers_memory = memory;
      AutonomySystem._powers_rf = rf;
    }
    return AutonomySystem._powers;
  }

  // True when at least one of `rooms` is built.
  static _any_built(world, rooms) {
    for (const r of rooms) {
      if (gd.has(world.rooms_built, r)) {
        return true;
      }
    }
    return false;
  }

  static _stock_ok(world, a) {
    for (const item of Object.keys(a['consumes'])) {
      if (gd.int(gd.get(world.stock, item, 0)) < gd.int(a['consumes'][item])) {
        return false;
      }
    }
    return true;
  }

  // "" when `p` can start the action now, else the first failing reason.
  // `object_uid` -1 means "any free object of the action's type".
  static can_do(world, p, action_id, object_uid) {
    if (!p.alive) {
      return 'dead';
    }
    const a = gd.get(world.pack.actions, action_id, {});
    if (gd.is_empty(a)) {
      return 'no_action';
    }
    if (!_in(a['stages'], p.stage(world.pack))) {
      return 'stage';
    }
    const type = gd.str(a['object']);
    if (type !== '') {
      if (object_uid >= 0) {
        if (gd.str(gd.get(world.object(object_uid), 'type', '')) !== type) {
          return 'no_object';
        }
      } else if (!world.objects.some(o => o.type === type)) {
        return 'no_object';
      }
      if (AutonomySystem._free_object(world, p, a, object_uid) < 0) {
        return 'busy';
      }
    } else if (a['rooms'].length !== 0 && !AutonomySystem._any_built(world, a['rooms'])) {
      return 'no_place';
    }
    const work = a['work'];
    if (!gd.is_empty(work) && gd.str(gd.get(work, 'track', '')) !== p.track) {
      return 'wrong_track';
    }
    if (!AutonomySystem._requires_ok(p, a['requires'])) {
      return 'requires';
    }
    if (p.pregnant_until > 0 && AutonomySystem._avoid_tag(world.pack) !== '' && gd.has(gd.get(a, 'tags', []), AutonomySystem._avoid_tag(world.pack))) {
      return 'requires';
    }
    if (gd.str(gd.get(a, 'completes_story', '')) !== '' && !StorySystem.finale_open(world, gd.str(a['completes_story']))) {
      return 'requires';
    }
    if (gd.str(gd.get(a, 'serves', '')) !== '' && !DishSystem.may_serve(world, gd.str(a['serves']))) {
      return 'requires';
    }
    if (gd.truthy(gd.get(a, 'mourns', false)) && !FamilySystem.has_dead(world)) {
      return 'requires';
    }
    if (!FestivalSystem.allows(world, gd.get(a, 'festivals', []))) {
      return 'not_festival';
    }
    if (WeatherSystem.action_factor(world, a, WeatherSystem.place_kind(world.pack, a)) === 0.0) {
      return 'weather';
    }
    if (AutonomySystem.target_kind(a) !== '' && AutonomySystem._first_free_target(world, a, p) < 0) {
      return 'no_target';
    }
    if (!AutonomySystem._stock_ok(world, a)) {
      return 'no_stock';
    }
    return '';
  }

  // What an action aims at: "mess", "collectible", "person", "dish", "pet", "patient" or "".
  static target_kind(a) {
    if (gd.str(a['cleans']) !== '') {
      return 'mess';
    }
    if (gd.truthy(a['picks'])) {
      return 'collectible';
    }
    const eats = gd.get(a, 'eats');
    if (eats !== null && !gd.is_empty(eats)) {
      return TARGET_DISH;
    }
    const tends = gd.get(a, 'tends');
    if (tends !== null && !gd.is_empty(tends)) {
      return TARGET_PERSON;
    }
    const pet = gd.get(a, 'pet');
    if (pet !== null && !gd.is_empty(pet) && !gd.truthy(gd.get(pet, 'watch', false))) {
      return TARGET_PET;
    }
    if (gd.truthy(gd.get(a, 'treats', false))) {
      return TARGET_PATIENT;
    }
    return '';
  }

  // The baby `p` could care for with an action that tends `ids` by `gains` (-1 for none).
  // Sets `_tend_gain` to that baby's gain, scored like a need gain.
  static _tend_target(world, ids, gains, p) {
    let best = -1;
    let best_gain = -1.0;
    for (const b of world.babies()) {
      if (b === p || !b.alive || b.stage(world.pack) !== 'baby') {
        continue;
      }
      if (AutonomySystem.target_claimed(world, b.uid, 'person', p)) {
        continue;
      }
      let g = 0.0;
      for (let k = 0; k < ids.length; k++) {
        const nv = gd.get(b.needs, ids[k]);
        if (nv !== null) {
          const room = 100.0 - gd.float(nv);
          g += gd.minf(gains[k], room) * room / 100.0;
        }
      }
      if (g > best_gain) {
        best_gain = g;
        best = b.uid;
      }
    }
    AutonomySystem._tend_gain = gd.maxf(best_gain, 0.0);
    return best;
  }

  // `_tend_target` for an action's `tends`.
  static tend_target_for(world, a, p) {
    const ids = [];
    const gains = [];
    const tends = gd.get(a, 'tends', {});
    for (const n of Object.keys(tends)) {
      ids.push(gd.str(n));
      gains.push(gd.maxf(gd.float(tends[n]), 0.0));
    }
    return AutonomySystem._tend_target(world, ids, gains, p);
  }

  // True when a living person other than `except` is going for target `uid` with an action
  // of this `kind`.
  static target_claimed(world, uid, kind, except) {
    for (const q of world.people) {
      if (q === except || !q.alive || gd.is_empty(q.current)) {
        continue;
      }
      if (gd.int(gd.get(q.current, 'target_uid', -1)) === uid && AutonomySystem.target_kind(world.pack.actions[q.current['action']]) === kind) {
        return true;
      }
    }
    return false;
  }

  // Starts an action (no checks: callers use `can_do` first). Replaces whatever `p` was doing.
  static start(world, p, action_id, object_uid, target_uid = -1) {
    AutonomySystem.cancel(world, p);
    const a = world.pack.actions[action_id];
    const kind = AutonomySystem.target_kind(a);
    if (target_uid < 0 && kind !== '') {  // (`_first_free_target` gives -1 without a kind)
      target_uid = AutonomySystem._first_free_target(world, a, p);
    }
    let uid = gd.str(a['object']) !== '' ? AutonomySystem._free_object(world, p, a, object_uid) : -1;
    for (const item of Object.keys(a['consumes'])) {
      world.stock[item] = gd.int(gd.get(world.stock, item, 0)) - gd.int(a['consumes'][item]);
      if (!gd.is_empty(world.pets)) {
        PetSystem.on_consumed(world, gd.str(item), gd.int(a['consumes'][item]));
      }
    }
    if (target_uid >= 0 && !gd.is_empty(world.pets) && kind === TARGET_PET) {
      PetSystem.on_tended(world, target_uid, p.uid);
    }
    if (uid < 0 && target_uid >= 0 && kind === TARGET_DISH) {
      // Eating: at the table (or stove) the dish stands on.
      uid = gd.int(gd.get(DishSystem.find(world, target_uid), 'object_uid', -1));
    }
    p.current = {
      action: action_id, object_uid: uid, target_uid: target_uid,
      remaining_s: AutonomySystem.duration_s(world, a),
    };
    const rooms = gd.get(a, 'rooms', []);
    if (rooms.length !== 0 && uid < 0) {
      const built = rooms.filter(r => gd.has(world.rooms_built, r));
      if (built.length !== 0) {
        p.current['room'] = gd.str(world.rng.pick(built));
      }
    }
    world.emit('action_started', { person: p.uid, action: action_id, object: uid, target: target_uid });
  }

  // Real seconds an action takes: `duration_min` minutes divided by the pack's
  // `action_speed`, rounded up to whole steps (at least one).
  static duration_s(world, a) {
    const full = gd.int(a['duration_min']) * 60;
    const speed = gd.float(world.pack.cfg('action_speed'));
    if (gd.truthy(gd.get(a, 'slow', false)) || speed === 1.0) {
      return full;
    }
    const s = Math.ceil(full / speed - 1e-9);
    return gd.maxi(Math.ceil(s / world.step_s), 1) * world.step_s;
  }

  // Drops the current action without any payout; the object becomes free.
  static cancel(world, p) {
    if (gd.is_empty(p.current)) {
      return;
    }
    if (gd.has(p.current, 'carry')) {
      CarrySystem.drop(world, p);
    }
    world.emit('action_cancelled', { person: p.uid, action: p.current['action'] });
    p.current = {};
  }

  // Pays the running action's need effects for `dt` seconds.
  static _progress(world, p, dt) {
    const cur = p.current;
    if (gd.has(cur, 'carry')) {
      CarrySystem.progress(world, p, dt);
      return;
    }
    const pack = world.pack;
    let c = gd.get(pack.autonomy_progress, cur['action']);
    if (c === null) {
      c = AutonomySystem._progress_entry(pack, gd.str(cur['action']));
    }
    const a = c[0];
    // A slow action with an `hours` window (sleep) ends as soon as the local hour is outside it.
    if (c[1] && !AutonomySystem._in_hours(world.local_hour(), c[2])) {
      AutonomySystem._finish(world, p);
      return;
    }
    const speed = gd.float(pack.cfg('action_speed'));
    let dur = c[6];
    if (c[7] !== speed || c[8] !== world.step_s) {
      dur = AutonomySystem.duration_s(world, a);
      c[6] = dur;
      c[7] = speed;
      c[8] = world.step_s;
    }
    let remaining = gd.int(cur['remaining_s']);
    if (remaining > dur && speed !== 1.0) {
      remaining = dur;
      cur['remaining_s'] = remaining;
    }
    const needs = c[3];
    if (!gd.is_empty(needs) || c[5]) {  // most actions only count down
      const paid = gd.clampf(dt - (remaining - dur), 0.0, dt);
      const gain_frac = paid / dur;
      const cost_frac = paid / (gd.float(a['duration_min']) * 60.0);
      let own = gd.get(a, 'self_factor');  // null for nearly every action: full gains
      if (own !== null && gd.truthy(gd.get(cur, 'led', false))) {
        own = null;  // the player brought them here: the full gains
      }
      for (const n of Object.keys(needs)) {
        if (gd.has(p.needs, n)) {
          let v = gd.float(needs[n]);
          if (own !== null && v > 0.0) {
            v *= AutonomySystem.self_factor(a, gd.str(n));
          }
          let nv = gd.clampf(gd.float(p.needs[n]) + v * (v >= 0.0 ? gain_frac : cost_frac), 0.0, 100.0);
          if (v > 0.0 && p.mood_cap < 100.0 && n === pack.cfg('praise_need')) {
            // Without the player's attention, one's own doings only lift the mood so far.
            nv = gd.minf(nv, gd.maxf(gd.float(p.needs[n]), p.mood_cap));
          }
          p.needs[n] = nv;
        }
      }
      if (c[5]) {
        const tends = c[4];
        const t = world.person(gd.int(gd.get(cur, 'target_uid', -1)));
        if (t !== null && t !== undefined && t.alive) {
          for (const n of Object.keys(tends)) {
            if (gd.has(t.needs, n)) {
              t.needs[n] = gd.clampf(gd.float(t.needs[n]) + gd.float(tends[n]) * gain_frac, 0.0, 100.0);
            }
          }
        }
      }
    }
    remaining -= Math.trunc(dt);
    cur['remaining_s'] = remaining;
    if (remaining <= 0) {
      AutonomySystem._finish(world, p);
    }
  }

  // What `_progress` reads of action `id` on every step, kept on the pack: [the action, slow
  // with an `hours` window, its hours, its needs, its tends, whether it tends, then
  // `duration_s` and the action speed and step length it was worked out for].
  static _progress_entry(pack, id) {
    const a = pack.actions[id];
    const tends = gd.get(a, 'tends');
    const tending = tends !== null && !gd.is_empty(tends);
    const c = [a, gd.truthy(gd.get(a, 'slow', false)) && a['hours'].length !== 0, a['hours'],
      a['needs'], tending ? tends : {}, tending, 0, NaN, 0];
    pack.autonomy_progress[id] = c;
    return c;
  }

  // What share of action `a`'s gain of need `n` a person gets doing it of their own accord.
  static self_factor(a, n) {
    const sf = gd.get(a, 'self_factor');
    if (sf === null) {
      return 1.0;
    }
    if (gd.isDict(sf)) {
      return gd.float(gd.get(sf, n, 1.0));
    }
    return gd.float(sf);
  }

  // True while `p`'s running action raises need `n`; with `led_only`, only an action the
  // player brought them to.
  static raising(world, p, n, led_only = false) {
    if (gd.is_empty(p.current)) {
      return false;
    }
    const led = gd.truthy(gd.get(p.current, 'led', false));
    if (led_only && !led) {
      return false;
    }
    const a = world.pack.actions[p.current['action']];
    if (gd.float(gd.get(a['needs'], n, 0.0)) <= 0.0) {
      return false;
    }
    return led || AutonomySystem.self_factor(a, n) > 0.0;
  }

  // True for an action whose fix the player leads (`self_factor` or `player_only`).
  static player_led(a) {
    return gd.has(a, 'self_factor') || gd.truthy(gd.get(a, 'player_only', false));
  }

  // Runs once when an action's time is up.
  static _finish(world, p) {
    const id = gd.str(p.current['action']);
    const action = world.pack.actions[id];
    // What was swept up or picked up may still have to be carried to its place.
    let carry = {};
    if (gd.str(action['cleans']) !== '') {
      const m = MessSystem.find(world, gd.int(gd.get(p.current, 'target_uid', -1)));
      const later = !gd.is_empty(m) && AutonomySystem._carries(world, 'mess', m);
      if (later) {
        carry = { kind: 'mess', thing: gd.duplicate(m, true) };
      }
      MessSystem.clean(world, gd.int(gd.get(p.current, 'target_uid', -1)), p.uid, !later);
    }
    if (gd.truthy(action['picks'])) {
      const c = CollectibleSystem.find(world, gd.int(gd.get(p.current, 'target_uid', -1)));
      if (!gd.is_empty(c) && !gd.has(c, 'story') && AutonomySystem._carries(world, 'collectible', c)) {
        gd.erase(world.collectibles, c);
        carry = { kind: 'collectible', thing: c };
      } else {
        CollectibleSystem.collect(world, p, gd.int(gd.get(p.current, 'target_uid', -1)));
      }
    }
    const eats = gd.get(action, 'eats');
    if (eats !== null && !gd.is_empty(eats)) {
      DishSystem.eat(world, gd.int(gd.get(p.current, 'target_uid', -1)));
    }
    if (gd.str(gd.get(action, 'serves', '')) !== '') {
      DishSystem.serve(world, gd.str(action['serves']));
    }
    const pet = gd.get(action, 'pet');
    if (pet !== null && !gd.is_empty(pet) && !gd.truthy(gd.get(pet, 'watch', false))) {
      PetSystem.cared(world, p, gd.int(gd.get(p.current, 'target_uid', -1)), id);
    }
    if (gd.truthy(gd.get(action, 'treats', false))) {
      IllnessSystem.treated(world, p, gd.int(gd.get(p.current, 'target_uid', -1)));
    }
    const yields = gd.get(action, 'yields');
    if (yields !== null && !gd.is_empty(yields)) {
      for (const k of Object.keys(yields)) {
        const n = gd.roundi(gd.float(yields[k]) * WeatherSystem.yield_factor(world, gd.str(k))) + ServiceSystem.yield_bonus(world, gd.str(k));
        world.stock[k] = gd.int(gd.get(world.stock, k, 0)) + n;
      }
    }
    const mess = action['mess'];
    if (!gd.is_empty(mess) && world.rng.chance(gd.float(gd.get(mess, 'chance', 0.0)))) {
      const room = gd.str(gd.get(world.object(gd.int(gd.get(p.current, 'object_uid', -1))), 'room', ''));
      MessSystem.spawn(world, gd.str(mess['type']), room);
    }
    if (!gd.is_empty(action['work'])) {
      EconomySystem.on_work_finished(world, p, AutonomySystem.duration_s(world, action) / 60.0);
    } else if (gd.str(gd.get(action, 'counts_as', '')) !== '' && gd.str(action['counts_as']) === p.track) {
      // Work of their own livelihood done about the house (feeding the animals for a farmer).
      EconomySystem.on_work_finished(world, p, AutonomySystem.duration_s(world, action) / 60.0);
    }
    if (gd.str(gd.get(action, 'completes_story', '')) !== '') {
      StorySystem.complete(world, gd.str(action['completes_story']), p);
    }
    if (gd.truthy(gd.get(action, 'mourns', false))) {
      FamilySystem.mourned(world, p, id);
    }
    const outing = gd.get(action, 'outing');
    if (outing !== null && !gd.is_empty(outing)) {
      OutingSystem.come_back(world, p, id);
    }
    const led = gd.truthy(gd.get(p.current, 'led', false));
    p.current = {};
    p.last_action = id;
    p.last_action_t = world.now;
    p.recent_actions.unshift(id);
    p.recent_actions.length = gd.mini(p.recent_actions.length, gd.int(world.pack.cfg('repeat_memory')));
    LivelihoodSystem.on_finished(world, p, id);
    world.emit('action_finished', { person: p.uid, action: id });
    if (!gd.is_empty(p.wish)) {
      WishSystem.on_action_finished(world, p, id, led);
    }
    if (!gd.is_empty(p.ask)) {
      AskSystem.on_action_finished(world, p, id, led);
    }
    if (!gd.is_empty(carry)) {
      const started = gd.is_empty(p.current) && CarrySystem.begin(world, p, id, gd.str(carry.kind), carry.thing, led);
      if (!started) {  // (something else took them meanwhile: it counts where it is)
        if (gd.str(carry.kind) === 'collectible') {
          CollectibleSystem.settle(world, p, carry.thing);
        } else {
          MessSystem.scrap(world, gd.str(gd.get(carry.thing, 'type', '')), p.uid);
        }
      }
    }
  }

  // True when `thing` (a mess or a collectible) has a place to be carried to from where it lies.
  static _carries(world, kind, thing) {
    const stow = CarrySystem.stow_type(world.pack, kind, gd.str(gd.get(thing, 'type', '')));
    return stow !== '' && CarrySystem.destination(world, stow, gd.str(gd.get(thing, 'room', '')), gd.int(gd.get(thing, 'x', 0)), gd.int(gd.get(thing, 'y', 0))) >= 0;
  }

  // First unclaimed target for the action's kind (-1 when it has none or none is free).
  static _first_free_target(world, a, p) {
    switch (AutonomySystem.target_kind(a)) {
      case 'mess':
        return MessSystem.first_free(world, gd.str(a['cleans']), p);
      case 'collectible':
        return CollectibleSystem.first_free(world, p);
      case 'person':
        return AutonomySystem.tend_target_for(world, a, p);
      case 'dish':
        return DishSystem.first_free(world, a['eats'], p);
      case 'pet':
        return PetSystem.target_for(world, a, p);
      case 'patient':
        return IllnessSystem.patient_for(world, p);
    }
    return -1;
  }

  static _choose(world, p) {
    // A weighted pick among the best few (`choice_pool`), best first.
    const top = AutonomySystem.candidates(world, p, gd.int(world.pack.cfg('choice_pool')));
    if (top.length === 0) {
      return;
    }
    const weights = [];
    for (const cand of top) {
      weights.push(cand.score);
    }
    const pick = world.rng.weighted_pick(top, weights);
    AutonomySystem.start(world, p, pick.action, pick.object_uid, gd.int(gd.get(pick, 'target_uid', -1)));
    if (!gd.is_empty(p.ask)) {
      AskSystem.on_chosen(world, p, pick.action);
    }
  }

  // `hour` is the local hour (negative: read it from the world).
  static _score(world, p, a, hour = -1.0) {
    if (gd.truthy(gd.get(a, 'player_only', false))) {
      return 0.0;  // never chosen by the person (see `candidates`)
    }
    let gain = 0.0;
    for (const n of Object.keys(a['needs'])) {
      if (gd.has(p.needs, n)) {
        gain += gd.minf(gd.maxf(gd.float(a['needs'][n]), 0.0) * AutonomySystem.self_factor(a, gd.str(n)), 100.0 - gd.float(p.needs[n])) * (100.0 - gd.float(p.needs[n])) / 100.0;
      }
    }
    let score = (gd.float(gd.get(a, 'base', 0)) + gain) * gd.float(gd.get(p.habits, a['id'], 1.0));
    for (const t of gd.get(a, 'tags', [])) {
      if (_in(p.likes, t)) {
        score *= 1.5;
      }
      if (_in(p.dislikes, t)) {
        score *= 0.5;
      }
    }
    const hours = gd.get(a, 'hours', []);
    if (hours.length !== 0 && !AutonomySystem._in_hours(hour >= 0.0 ? hour : world.local_hour(), hours)) {
      score *= 0.1;
    }
    const wf = WeatherSystem.action_factor(world, a, WeatherSystem.place_kind(world.pack, a))
      * FestivalSystem.action_factor(world.pack, a, FestivalSystem.id_at(world.pack, world.now, world.utc_offset));
    if (wf !== 1.0) {
      score *= wf;
    }
    const memory = gd.int(world.pack.cfg('repeat_memory'));
    if (memory === 1) {  // the default: only the last action
      if (gd.str(a['id']) === p.last_action) {
        score *= gd.float(world.pack.cfg('repeat_factor'));
      }
    } else {
      // Found at position k (0 = most recent) of the last `memory` actions: repeat_factor
      // to the power (memory - k) / memory, so older repeats are damped less.
      const k = gd.find(p.recent_actions, a['id']);
      if (k >= 0 && k < memory) {
        // TODO(翻译): Math.pow 与 Godot（C 库）pow 末位可能不同。
        score *= Math.pow(gd.float(world.pack.cfg('repeat_factor')), (memory - k) / memory);
      }
    }
    if (p.mood === 'depressed' && !gd.has(a['requires'], 'mood')) {
      score *= gd.float(world.pack.cfg('mood_depressed_factor'));
    }
    if (!gd.is_empty(p.wish) && gd.has(WishSystem.wished_actions(world, p), a['id'])) {
      score *= gd.float(world.pack.cfg('wish_do_factor'));
    }
    if (!gd.is_empty(p.ask)) {
      const ix = gd.get(world.pack.autonomy_index, a['id']);
      if (ix !== null && Array.prototype.includes.call(AskSystem.fixers(world.pack, gd.str(p.ask['id'])), gd.int(ix))) {
        score *= AskSystem.fix_factor(world.pack, p);
      }
    }
    return score;
  }

  // `[from, to)` in local hours; from > to wraps past midnight.
  static _in_hours(h, hours) {
    const from = gd.float(hours[0]);
    const to = gd.float(hours[1]);
    if (from <= to) {
      return h >= from && h < to;
    }
    return h >= from || h < to;
  }

  static _requires_ok(p, req) {
    if (gd.has(req, 'sick') && gd.truthy(req['sick']) !== (p.illness !== '')) {
      return false;
    }
    if (gd.has(req, 'mood') && p.mood !== gd.str(req['mood'])) {
      return false;
    }
    if (gd.has(req, 'illness') && p.illness !== gd.str(req['illness'])) {
      return false;
    }
    if (gd.has(req, 'pregnant') && gd.truthy(req['pregnant']) !== (p.pregnant_until > 0)) {
      return false;
    }
    const below = gd.get(req, 'need_below', {});
    for (const n of Object.keys(below)) {
      if (gd.float(gd.get(p.needs, n, 100.0)) >= gd.float(below[n])) {
        return false;
      }
    }
    return true;
  }

  // uid of an object of the action's type that is free for `p` (`object_uid` >= 0 asks for that
  // exact one), else -1. An object `p` is already using does not count as occupied for them.
  static _free_object(world, p, a, object_uid) {
    const type = a['object'];
    for (const o of world.objects) {
      if ((object_uid >= 0 && o.uid !== object_uid) || o.type !== type) {
        continue;
      }
      // Occupied when it already has as many other users as its type's `capacity`.
      const uid = gd.int(o.uid);
      let users = 0;
      for (const q of world.people) {
        if (q !== p && q.alive && !gd.is_empty(q.current) && gd.int(gd.get(q.current, 'object_uid', -1)) === uid) {
          users += 1;
        }
      }
      if (users < gd.int(gd.get(gd.get(world.pack.object_types, o['type'], {}), 'capacity', 1))) {
        return o.uid;
      }
    }
    return -1;
  }
}
