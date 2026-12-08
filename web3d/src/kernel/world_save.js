// 照 game/kernel/sim/world_save.gd 逐行翻。
// Turns a World into save data and back, and checks save data before anything is built.
// `World.to_dict` / `World.from_dict` are the public entry points; this holds the work.
//
// 浮点编码：Godot 版把每个 float 写成 {"$f": "<64 位 IEEE 位模式的有符号十进制>"}。JS 分不出 int/float，
// 所以 to_dict 里浮点照普通数字写（结构、字段顺序和原版一样）；from_dict 两种都收：普通数字原样，
// {"$f": bits} 用 BigInt + DataView 还原成 double（见 _decode）。
//
// 存档里是 float 的字段（以后要按 Godot 格式输出 / 比对时用）：
//   顶层：acc；market.speed.factor
//   person（people[]、candidate、proposals[].person）：age, lifespan, needs.* , habits.* , progress, aptitude, work_carry
//   pets[]：age, lifespan, needs.* , weight
//   pet_offer.age；pet_saved.*（每个值）
//   letters.list[].choices[].effect：amount、hours（effect.type != "money" 时；"money" 的 amount 是 int）
//   另外：objects / messes / collectibles / dishes / current / doctor / secondhand 等字典里若被别的系统塞了 float，
//   Godot 也会按类型编码成 $f——这些字段由其它系统决定，本文件看不到。
//   int 键字典：income_carry（person uid -> int），存档里写成字符串键。
import * as gd from './gd.js';
import { World } from './world.js';
import { Person } from './person.js';
import { Pet } from './pet.js';
import { HouseSystem } from './house_system.js';
import { CollectibleSystem } from './collectible_system.js';
import { StorySystem } from './story_system.js';
import { WeatherSystem } from './weather_system.js';
import { PetSystem } from './pet_system.js';
import { BirthSystem } from './birth_system.js';
import { MoodSystem } from './mood_system.js';
import { LetterSystem } from './letter_system.js';

const TYPE_DICT = v => gd.isDict(v);
const TYPE_ARRAY = v => Array.isArray(v);

export class WorldSave {
  static _PHASES = ['adopting', 'living', 'over', 'invalid'];

  // Everything that decides what happens next, as plain data (deep copy; JSON-safe).
  // Not saved: `offline` (transient) and undrained events. Ints used as dictionary keys
  // (`income_carry`) are written as strings, because JSON keys always are.
  static to_dict(w) {
    return WorldSave._encode(WorldSave._snapshot(w));
  }

  static _snapshot(w) {
    const carry = {};
    for (const uid of Object.keys(w.income_carry)) {   // int 键
      carry[gd.str(uid)] = w.income_carry[uid];
    }
    const ppl = [];
    for (const p of w.people) ppl.push(p.to_dict());
    const out = {
      version: World.SAVE_VERSION, pack_id: w.pack.id, seed: w.rng.get_state()['seed'],
      rng: w.rng.get_state(), phase: w.phase, now: w.now, utc_offset: w.utc_offset,
      acc: w._acc, next_uid: w._next_uid, money: w.money, people: ppl,
      objects: gd.duplicate(w.objects, true), stock: gd.duplicate(w.stock, true),
      inventory: gd.duplicate(w.inventory, true), income_carry: carry,
      messes: gd.duplicate(w.messes, true), rooms_built: gd.duplicate(w.rooms_built),
      stats: gd.duplicate(w.stats, true), collectibles: gd.duplicate(w.collectibles, true),
      collection: gd.duplicate(w.collection, true), goals_done: gd.duplicate(w.goals_done),
      married: w.married, candidate: gd.duplicate(w.candidate, true),
      proposals: gd.duplicate(w.proposals, true), next_proposal_at: w.next_proposal_at,
      declined_once: w.declined_once, adopted_once: w.adopted_once,
    };
    // Optional: written only once a story has unlocked (older saves and story-less packs lack it).
    if (!gd.is_empty(w.stories)) out['stories'] = gd.duplicate(w.stories, true);
    // Optional: written only once something is kept in the box (older saves lack it).
    if (!gd.is_empty(w.box)) out['box'] = gd.duplicate(w.box, true);
    if (w.weather_slot >= 0) {  // optional: only once a pack with seasons has rolled the weather
      out['weather'] = { season: w.season, now: w.weather, slot: w.weather_slot, wet_until: w.wet_until };
    }
    if (w.festival !== '') out['festival'] = w.festival;  // optional: only while a festival is on
    if (w.clean_paid_day >= 0) out['clean_paid_day'] = w.clean_paid_day;  // optional
    if (!gd.is_empty(w.dishes)) out['dishes'] = gd.duplicate(w.dishes, true);  // optional: only while food is out
    if (w.birth_blocked) out['birth_blocked'] = true;  // optional: written only while true
    // Optional, written only once there is something to keep.
    if (!gd.is_empty(w.pets)) {
      const pets = [];
      for (const pet of w.pets) pets.push(pet.to_dict());
      out['pets'] = pets;
    }
    if (!gd.is_empty(w.pet_offer)) out['pet_offer'] = gd.duplicate(w.pet_offer, true);
    if (!gd.is_empty(w.pet_saved)) out['pet_saved'] = gd.duplicate(w.pet_saved, true);
    if (w.pet_grief_until > 0) out['pet_grief_until'] = w.pet_grief_until;
    if (!gd.is_empty(w.pet_buyer)) out['pet_buyer'] = gd.duplicate(w.pet_buyer, true);
    if (w.letter_next > 1) {  // optional: only once a letter came (older saves lack it)
      out['letters'] = { list: gd.duplicate(w.letters, true), next: w.letter_next, minor_at: w.letter_minor_at };
    }
    // Optional, written only once the market has something to keep (older saves lack it).
    const market = {};
    if (!gd.is_empty(w.secondhand)) market['secondhand'] = gd.duplicate(w.secondhand, true);
    if (!gd.is_empty(w.services_bought)) market['bought'] = gd.duplicate(w.services_bought, true);
    if (w.ticket_next > 1) {
      market['tickets'] = gd.duplicate(w.tickets, true);
      market['ticket_next'] = w.ticket_next;
    }
    if (w.helper_until > 0) market['helper'] = { until: w.helper_until, service: w.helper_service };
    if (w.adopt_service !== '') market['adopt_service'] = w.adopt_service;
    if (!gd.is_empty(w.doctor)) market['doctor'] = gd.duplicate(w.doctor, true);
    if (w.speed_until > 0 || w.clock_lead !== 0) {
      market['speed'] = { until: w.speed_until, factor: w.speed_factor, lead: w.clock_lead };
    }
    if (!gd.is_empty(market)) out['market'] = market;
    return out;
  }

  // Rebuilds a world from `to_dict` output, also after a JSON round trip. Returns null whenever
  // `restore` reports an error.
  static from_dict(pack, saved) {
    return WorldSave.restore(pack, saved)['world'];
  }

  // {world: World or null, error}: error "corrupt" for a wrong version or pack, a missing key
  // or a value of the wrong shape; "pack_changed" when well-shaped data names an id this pack
  // no longer has (or lacks one of its needs), i.e. the pack's content was updated.
  static restore(pack, saved) {
    const bad = [];
    const d = WorldSave._decode(saved, bad);
    // 原文 d 声明为 Dictionary；saved 本身若是 {"$f":..} 会解成数字，Godot 那里会报引擎错，这里按 corrupt 处理。
    if (pack === null || pack === undefined || !gd.isDict(d) || bad.length > 0 || !WorldSave._valid_save(pack, d)) {
      return { world: null, error: 'corrupt' };
    }
    if (!WorldSave._ids_known(pack, d)) return { world: null, error: 'pack_changed' };
    return { world: WorldSave._build(pack, d), error: '' };
  }

  static _build(pack, d) {
    // 种子是 64 位整数的十进制字符串，用 BigInt 传给 SimRng（number 会丢精度）。
    const w = new World(pack, BigInt(d['seed']));
    w.rng.set_state(d['rng']);
    w.phase = d['phase'];
    w.now = gd.int(d['now']);
    w.utc_offset = gd.int(d['utc_offset']);
    w._acc = gd.float(d['acc']);
    w._next_uid = gd.int(d['next_uid']);
    w.money = gd.int(d['money']);
    w.people.length = 0;
    for (const pd of d['people']) w.people.push(WorldSave._gain_needs(pack, Person.from_dict(pd)));
    w.objects.length = 0;
    for (const o of d['objects']) w.objects.push(WorldSave._ints(o, ['uid', 'x', 'y']));
    w.stock = WorldSave._int_values(d['stock']);
    w.inventory = WorldSave._int_values(d['inventory']);
    w.income_carry = {};
    for (const k of Object.keys(d['income_carry'])) {
      w.income_carry[gd.int(k)] = gd.int(d['income_carry'][k]);   // int 键
    }
    w.messes.length = 0;
    for (const m of d['messes']) w.messes.push(WorldSave._ints(m, ['uid', 'x', 'y']));
    w.rooms_built.length = 0;
    for (const r of d['rooms_built']) w.rooms_built.push(gd.str(r));
    // A save from before the pack built more rooms from the start gains them.
    for (const id of Object.keys(pack.rooms)) {
      if (gd.get(pack.rooms[id], 'built', null) === true && !w.rooms_built.includes(gd.str(id))) {
        w.rooms_built.push(gd.str(id));
      }
    }
    // A room that shrank since the save keeps what stood in it: see `_fit_to_rooms`.
    WorldSave._fit_to_rooms(w);
    // ...and the fixed furniture of its rooms.
    if (gd.bool(d['adopted_once'])) {
      for (const room of w.rooms_built) HouseSystem.place_props(w, room, true);
    }
    w.stats = WorldSave._int_values(d['stats']);
    w.collectibles.length = 0;
    for (const c of d['collectibles']) w.collectibles.push(WorldSave._ints(c, ['uid', 'x', 'y', 'expires_at']));
    for (const c of w.collectibles) WorldSave._clamp_into_room(pack, c);
    w.collection = WorldSave._int_values(d['collection']);
    // A save from before the box: of each kind found, the first was kept and the rest sold.
    w.box = {};
    if (gd.has(d, 'box')) {
      w.box = WorldSave._int_values(d['box']);
    } else if (CollectibleSystem.keeps(pack)) {
      for (const k of Object.keys(w.collection)) {
        if (gd.int(w.collection[k]) > 0) w.box[k] = 1;
      }
    }
    w.goals_done.length = 0;
    for (const g of d['goals_done']) w.goals_done.push(gd.str(g));
    w.married = d['married'];
    w.candidate = gd.is_empty(d['candidate']) ? {} : WorldSave._gain_needs(pack, Person.from_dict(d['candidate'])).to_dict();
    w.proposals.length = 0;
    for (const pr of d['proposals']) {
      const prop = {
        id: gd.int(pr['id']), person: WorldSave._gain_needs(pack, Person.from_dict(pr['person'])).to_dict(),
        savings: gd.int(pr['savings']), expires_at: gd.int(pr['expires_at']),
      };
      if (gd.has(pr, 'for')) prop['for'] = gd.int(pr['for']);  // optional: only with births on
      w.proposals.push(prop);
    }
    w.next_proposal_at = gd.int(d['next_proposal_at']);
    w.declined_once = d['declined_once'];
    w.adopted_once = d['adopted_once'];
    w.stories = {};
    const sd = gd.get(d, 'stories', {});  // absent in saves from before stories existed
    for (const sid of Object.keys(sd)) {
      const found = [];
      for (const f of sd[sid]['found']) found.push(gd.str(f));
      w.stories[gd.str(sid)] = { found: found, stage: gd.str(sd[sid]['stage']) };
    }
    w.blessing_illness = StorySystem.illness_factor(w);
    w.birth_blocked = gd.bool(gd.get(d, 'birth_blocked', false));
    const wd = gd.get(d, 'weather', {});  // absent in older saves and packs without seasons
    if (!gd.is_empty(wd) && WeatherSystem.enabled(pack)) {
      w.season = gd.str(wd['season']);
      w.weather = !gd.is_empty(WeatherSystem.weather_entry(pack, gd.str(wd['now']))) ? gd.str(wd['now']) : '';
      w.weather_slot = w.weather !== '' ? gd.int(wd['slot']) : -1;
      w.wet_until = gd.int(wd['wet_until']);
    }
    w.clean_paid_day = gd.int(gd.get(d, 'clean_paid_day', -1));  // absent in older saves
    // Absent in older saves and while no festival is on; one the pack no longer has is dropped.
    w.festival = gd.str(gd.get(d, 'festival', ''));
    if (!gd.has(pack.festivals, w.festival)) w.festival = '';
    w.dishes.length = 0;
    for (const dd of gd.get(d, 'dishes', [])) {  // absent in older saves and while no food is out
      if (gd.has(pack.dishes, gd.str(gd.get(dd, 'type', ''))) && gd.size(w.object(gd.int(gd.get(dd, 'object_uid', -1)))) > 0) {
        w.dishes.push(WorldSave._ints(dd, ['uid', 'object_uid', 'x', 'y', 'portions', 'expires_at']));
      }
    }
    w.pets.length = 0;
    for (const pd of gd.get(d, 'pets', [])) w.pets.push(Pet.from_dict(pd));  // absent before the first animal
    const po = gd.get(d, 'pet_offer', {});
    w.pet_offer = gd.is_empty(po) ? {} : {
      kind: gd.str(po['kind']), given: gd.str(po['given']),
      age: gd.float(po['age']), expires_at: gd.int(po['expires_at']),
    };
    w.pet_saved = {};
    const ps = gd.get(d, 'pet_saved', {});
    for (const k of Object.keys(ps)) w.pet_saved[gd.str(k)] = gd.float(ps[k]);
    w.pet_grief_until = gd.int(gd.get(d, 'pet_grief_until', 0));
    const pb = gd.get(d, 'pet_buyer', {});  // absent in older saves and while nobody waits
    w.pet_buyer = gd.is_empty(pb) ? {} : {
      pet: gd.int(pb['pet']), price: gd.int(pb['price']), expires_at: gd.int(pb['expires_at']),
    };
    const ld = gd.get(d, 'letters', {});  // absent in older saves and before the first letter
    if (!gd.is_empty(ld)) {
      w.letters.length = 0;
      for (const l of ld['list']) w.letters.push(WorldSave._letter(l));
      w.letter_next = gd.int(ld['next']);
      w.letter_minor_at = gd.int(ld['minor_at']);
    }
    WorldSave._restore_market(w, gd.get(d, 'market', {}));
    PetSystem.rebuild_held(w);
    if (BirthSystem.enabled(pack)) WorldSave._link_old_couple(w);
    if (MoodSystem.enabled(pack)) {
      for (const p of w.people) MoodSystem.refresh_cap(w, p);
    }
    w._events = [];
    return w;
  }

  // The market's part of a save (see `_snapshot`); `md` passed `_valid_market`. Listings and
  // services the pack no longer has are dropped.
  static _restore_market(w, md) {
    const sh = gd.get(md, 'secondhand', {});
    if (!gd.is_empty(sh)) {
      const list = [];
      for (const l of sh['list']) {
        const src = gd.str(l['kind']) === 'item' ? w.pack.items : w.pack.object_types;
        if (gd.has(src, gd.str(l['id']))) {
          list.push({ n: gd.int(l['n']), kind: gd.str(l['kind']), id: gd.str(l['id']), price: gd.int(l['price']), sold: gd.bool(l['sold']) });
        }
      }
      w.secondhand = { slot: gd.int(sh['slot']), list: list, next: gd.int(sh['next']) };
    }
    const bought = gd.get(md, 'bought', {});
    for (const k of Object.keys(bought)) {
      if (gd.has(w.pack.services, gd.str(k))) w.services_bought[gd.str(k)] = gd.int(bought[k]);
    }
    for (const t of gd.get(md, 'tickets', [])) {
      if (gd.has(w.pack.services, gd.str(t['service']))) {
        w.tickets.push({ id: gd.int(t['id']), service: gd.str(t['service']), draw_at: gd.int(t['draw_at']), amount: gd.int(t['amount']) });
      }
    }
    w.ticket_next = gd.int(gd.get(md, 'ticket_next', 1));
    const hd = gd.get(md, 'helper', {});
    if (!gd.is_empty(hd) && gd.has(w.pack.services, gd.str(hd['service']))) {
      w.helper_until = gd.int(hd['until']);
      w.helper_service = gd.str(hd['service']);
    }
    w.adopt_service = gd.str(gd.get(md, 'adopt_service', ''));
    if (!gd.has(w.pack.services, w.adopt_service)) {
      w.adopt_service = '';
      if (w.phase === 'living') w.candidate = {};  // an offer from a service the pack lost
    }
    const dd = gd.get(md, 'doctor', {});
    if (!gd.is_empty(dd) && gd.has(w.pack.services, gd.str(dd['service']))) {
      w.doctor = {
        person: gd.int(dd['person']), service: gd.str(dd['service']), phase: gd.str(dd['phase']),
        at: gd.int(dd['at']), fee: gd.int(dd['fee']),
      };
    }
    const sp = gd.get(md, 'speed', {});
    if (!gd.is_empty(sp)) {
      w.speed_until = gd.int(sp['until']);
      w.speed_factor = gd.float(sp['factor']);
      w.clock_lead = gd.int(sp['lead']);
    }
  }

  // Shape of the optional `market` part of a save.
  static _valid_market(m) {
    if (!TYPE_DICT(m)) return false;
    if (gd.has(m, 'secondhand')) {
      const sh = m['secondhand'];
      if (!WorldSave._has(sh, { slot: 'i', list: 'a', next: 'i' })) return false;
      for (const l of sh['list']) {
        if (!WorldSave._has(l, { n: 'i', kind: 's', id: 's', price: 'i', sold: 'b' }) || !['item', 'object'].includes(l['kind'])) return false;
      }
    }
    if (gd.has(m, 'bought') && !WorldSave._count_map(m['bought'])) return false;
    if (gd.has(m, 'tickets')) {
      if (!TYPE_ARRAY(m['tickets']) || !WorldSave._is_whole(gd.get(m, 'ticket_next', null))) return false;
      for (const t of m['tickets']) {
        if (!WorldSave._has(t, { id: 'i', service: 's', draw_at: 'i', amount: 'i' })) return false;
      }
    }
    if (gd.has(m, 'helper') && !WorldSave._has(m['helper'], { until: 'i', service: 's' })) return false;
    if (gd.has(m, 'adopt_service') && !WorldSave._is_str(m['adopt_service'])) return false;
    if (gd.has(m, 'doctor') && !(WorldSave._has(m['doctor'], { person: 'i', service: 's', phase: 's', at: 'i', fee: 'i' })
        && ['coming', 'examining'].includes(gd.str(m['doctor']['phase'])))) return false;
    if (gd.has(m, 'speed') && !WorldSave._has(m['speed'], { until: 'i', factor: 'n', lead: 'i' })) return false;
    return true;
  }

  // A save from before spouses were linked: a household that had its wedding links its first
  // man and first woman who are grown-ups.
  static _link_old_couple(w) {
    if (!w.married || w.people.some(p => p.spouse !== 0)) return;
    let man = null;
    let woman = null;
    for (const p of w.people) {
      if (!['adult', 'elder'].includes(p.stage(w.pack))) continue;
      if (p.gender === 'male' && man === null) man = p;
      else if (p.gender === 'female' && woman === null) woman = p;
    }
    if (man !== null && woman !== null) {
      man.spouse = woman.uid;
      woman.spouse = man.uid;
    }
  }

  // Godot 版：float -> {"$f": "<bits>"}。JS 分不出 int/float，浮点照普通数字写；这里只做深拷贝
  // （GFloat 记号拆回数字）。结构和原版一样。
  static _encode(v) {
    if (v instanceof gd.GFloat) return v.v;
    if (gd.isDict(v)) {
      const out = {};
      for (const k of Object.keys(v)) out[k] = WorldSave._encode(v[k]);
      return out;
    }
    if (Array.isArray(v)) return v.map(x => WorldSave._encode(x));
    return v;
  }

  // Inverse of `_encode`; a malformed float marker adds an entry to `bad`.
  // 收两种浮点：普通数字（JS 版写的）原样；{"$f": "<int64 十进制>"}（Godot 版写的）按位还原成 double。
  static _decode(v, bad) {
    if (gd.isDict(v)) {
      const ks = Object.keys(v);
      if (ks.length === 1 && gd.has(v, '$f')) {
        if (!WorldSave._is_i64(v['$f'])) {
          bad.push(true);
          return 0.0;
        }
        return WorldSave._bits_to_double(v['$f']);
      }
      const out = {};
      for (const k of ks) out[k] = WorldSave._decode(v[k], bad);
      return out;
    }
    if (Array.isArray(v)) return v.map(x => WorldSave._decode(x, bad));
    return v;
  }

  // "<int64 十进制>" -> 同一 64 位模式的 double（PackedByteArray.encode_s64 + decode_double，小端）。
  static _bits_to_double(s) {
    const dv = new DataView(new ArrayBuffer(8));
    dv.setBigInt64(0, BigInt.asIntN(64, BigInt(s)), true);
    return dv.getFloat64(0, true);
  }

  // double -> "<int64 十进制>"（Godot 的 $f 写法；JS 版 to_dict 不用，留给比对工具）。
  static _double_to_bits(x) {
    const dv = new DataView(new ArrayBuffer(8));
    dv.setFloat64(0, x, true);
    return dv.getBigInt64(0, true).toString();
  }

  static _ints(src, int_keys) {
    const out = gd.duplicate(src, true);
    for (const k of int_keys) out[k] = gd.int(out[k]);
    return out;
  }

  static _int_values(src) {
    const out = {};
    for (const k of Object.keys(src)) out[gd.str(k)] = gd.int(src[k]);
    return out;
  }

  // --- validation: pure checks, nothing is built until all of it passes ---

  static _is_num(v) {
    return typeof v === 'number' && Number.isFinite(v);
  }

  // TODO(翻译): Godot 里 TYPE_INT 一律算整数（不管多大）；JS 分不出 int，统一按「有限、整数值、绝对值 < 9e15」判断。
  static _is_whole(v) {
    return typeof v === 'number' && Number.isFinite(v) && v === Math.floor(v) && Math.abs(v) < 9.0e15;
  }

  static _is_str(v) {
    return typeof v === 'string';
  }

  // A String holding a whole number that fits in 64 bits.
  static _is_i64(v) {
    if (!WorldSave._is_str(v) || !gd.is_valid_int(v)) return false;
    const neg = v.startsWith('-');
    let digits = v;
    if (digits.startsWith('-')) digits = digits.slice(1);   // trim_prefix("-")
    if (digits.startsWith('+')) digits = digits.slice(1);   // trim_prefix("+")
    digits = digits.replace(/^0+/, '');                     // lstrip("0")
    if (digits.length !== 19) return digits.length < 19;
    return digits <= (neg ? '9223372036854775808' : '9223372036854775807');
  }

  static _is_bool(v) {
    return typeof v === 'boolean';
  }

  // True when `d` is a Dictionary whose `kind`-typed keys are all present.
  // kind: "i" whole number, "n" number, "s" string, "b" bool, "a" array, "d" dictionary.
  static _has(d, spec) {
    if (!TYPE_DICT(d)) return false;
    for (const k of Object.keys(spec)) {
      if (!gd.has(d, k)) return false;
      const v = d[k];
      let ok = false;
      switch (spec[k]) {
        case 'i': ok = WorldSave._is_whole(v); break;
        case 'n': ok = WorldSave._is_num(v); break;
        case 's': ok = WorldSave._is_str(v); break;
        case 'b': ok = WorldSave._is_bool(v); break;
        case 'a': ok = TYPE_ARRAY(v); break;
        case 'd': ok = TYPE_DICT(v); break;
      }
      if (!ok) return false;
    }
    return true;
  }

  static _all_strings(a) {
    for (const v of a) {
      if (!WorldSave._is_str(v)) return false;
    }
    return true;
  }

  // Dictionary whose values are all whole numbers and whose keys are strings (`key_whole`:
  // strings holding a 64-bit whole number).
  static _count_map(v, key_whole = false) {
    if (!TYPE_DICT(v)) return false;
    for (const k of Object.keys(v)) {
      if (key_whole) {
        if (!WorldSave._is_i64(k)) return false;
      } else if (!WorldSave._is_str(k)) {
        return false;
      }
      if (!WorldSave._is_whole(v[k])) return false;
    }
    return true;
  }

  static _valid_person(p) {
    if (!WorldSave._has(p, {
      uid: 'i', given: 's', family: 's', gender: 's', age: 'n',
      lifespan: 'n', alive: 'b', needs: 'd', likes: 'a', dislikes: 'a',
      habits: 'd', praise_times: 'a', track: 's', level: 'i', progress: 'n',
      aptitude: 'n', illness: 's', current: 'd', last_action: 's', last_action_t: 'i',
    })) return false;
    for (const k of Object.keys(p['needs'])) {
      if (!(WorldSave._is_str(k) && WorldSave._is_num(p['needs'][k]))) return false;
    }
    if (!(WorldSave._all_strings(p['likes']) && WorldSave._all_strings(p['dislikes']))) return false;
    for (const k of Object.keys(p['habits'])) {
      if (!(WorldSave._is_str(k) && WorldSave._is_num(p['habits'][k]))) return false;
    }
    for (const t of p['praise_times']) {
      if (!WorldSave._is_whole(t)) return false;
    }
    if (gd.has(p, 'recent_actions') && !(TYPE_ARRAY(p['recent_actions']) && WorldSave._all_strings(p['recent_actions']))) {
      return false;  // optional: older saves lack it
    }
    // optional (older saves lack it); a fraction of a coin: 0 <= work_carry < 1
    if (gd.has(p, 'work_carry') && !(WorldSave._is_num(p['work_carry']) && gd.float(p['work_carry']) >= 0.0 && gd.float(p['work_carry']) < 1.0)) {
      return false;
    }
    if (gd.has(p, 'childhood')) {  // optional: older saves lack it; action id -> whole count >= 0
      if (!TYPE_DICT(p['childhood'])) return false;
      for (const k of Object.keys(p['childhood'])) {
        if (!(WorldSave._is_str(k) && WorldSave._is_whole(p['childhood'][k]) && gd.float(p['childhood'][k]) >= 0.0)) return false;
      }
    }
    // Optional (older saves lack them): the wish, the thanks, the mood and the generation.
    if (gd.has(p, 'wish') && !(TYPE_DICT(p['wish']) && (gd.is_empty(p['wish'])
        || WorldSave._has(p['wish'], { id: 's', expires_at: 'i' })))) return false;
    if (gd.has(p, 'wish_last') && !WorldSave._is_str(p['wish_last'])) return false;
    if (gd.has(p, 'look') && !WorldSave._is_str(p['look'])) return false;  // optional: older saves lack it
    if (gd.has(p, 'mood') && !(WorldSave._is_str(p['mood']) && ['', 'sad', 'depressed'].includes(p['mood']))) return false;
    for (const k of ['thanks_until', 'mood_low_s', 'mood_ok_s', 'generation', 'cared_at',
      'spouse', 'mother', 'father', 'pregnant_until', 'pregnant_by']) {
      if (gd.has(p, k) && !(WorldSave._is_whole(p[k]) && gd.float(p[k]) >= 0.0)) return false;
    }
    // Optional (older saves lack them): the day's earnings and what is being shared.
    if (gd.has(p, 'earned') && !(TYPE_DICT(p['earned']) && WorldSave._has(p['earned'], { day: 'i', n: 'i', told: 'i', shared_at: 'i' }))) return false;
    if (gd.has(p, 'share') && !(TYPE_DICT(p['share']) && WorldSave._has(p['share'], { kind: 's', n: 'i', level: 'i' }))) return false;
    const c = p['current'];
    if (gd.has(c, 'led') && typeof c['led'] !== 'boolean') return false;
    if (gd.has(c, 'room') && !WorldSave._is_str(c['room'])) return false;  // optional
    if (gd.has(c, 'carry') && !(TYPE_DICT(c['carry']) && WorldSave._has(c['carry'],
      { kind: 's', type: 's', uid: 'i', room: 's', x: 'i', y: 'i', total_s: 'i' })
        && (!gd.has(c['carry'], 'c') || TYPE_DICT(c['carry']['c'])))) {
      return false;  // optional: only while carrying something to its place
    }
    return gd.is_empty(c) || WorldSave._has(c, { action: 's', object_uid: 'i', target_uid: 'i', remaining_s: 'i' });
  }

  // Every entry has uid, x, y, a string `type`, plus `extra` whole-number keys and, when
  // `with_room`, a string `room`.
  static _valid_placed(a, with_room, extra) {
    if (!TYPE_ARRAY(a)) return false;
    const spec = { uid: 'i', type: 's', x: 'i', y: 'i' };
    for (const e of extra) spec[e] = 'i';
    if (with_room) spec['room'] = 's';
    for (const o of a) {
      if (!WorldSave._has(o, spec)) return false;
    }
    return true;
  }

  // Shape only: every key present with the right type and range; ids are not looked up here.
  static _valid_save(pack, d) {
    if (!WorldSave._has(d, {
      version: 'i', pack_id: 's', seed: 's', rng: 'd', phase: 's',
      now: 'i', utc_offset: 'i', acc: 'n', next_uid: 'i', money: 'i',
      people: 'a', objects: 'a', stock: 'd', inventory: 'd', income_carry: 'd',
      messes: 'a', rooms_built: 'a', stats: 'd', collectibles: 'a',
      collection: 'd', goals_done: 'a', married: 'b', candidate: 'd',
      proposals: 'a', next_proposal_at: 'i', declined_once: 'b', adopted_once: 'b',
    })) return false;
    if (gd.int(d['version']) !== World.SAVE_VERSION || d['pack_id'] !== pack.id) return false;
    if (!WorldSave._PHASES.includes(d['phase']) || !WorldSave._is_i64(d['seed']) || gd.int(d['money']) < 0) return false;
    // A partial step: below 60 s, the largest legal step.
    if (gd.float(d['acc']) < 0.0 || gd.float(d['acc']) >= 60.0) return false;
    if (!WorldSave._has(d['rng'], { seed: 's', state: 's' }) || !WorldSave._is_i64(d['rng']['seed'])
        || !WorldSave._is_i64(d['rng']['state'])) return false;
    for (const p of d['people']) {
      if (!WorldSave._valid_person(p)) return false;
    }
    if (!(WorldSave._valid_placed(d['objects'], true, []) && WorldSave._valid_placed(d['messes'], true, [])
        && WorldSave._valid_placed(d['collectibles'], true, ['expires_at']))) return false;
    for (const c of d['collectibles']) {
      if (gd.has(c, 'story') && !WorldSave._is_str(c['story'])) return false;
    }
    if (gd.has(d, 'stories')) {  // optional: older saves lack it
      if (!TYPE_DICT(d['stories'])) return false;
      for (const sid of Object.keys(d['stories'])) {
        const st = d['stories'][sid];
        if (!WorldSave._has(st, { found: 'a', stage: 's' }) || !WorldSave._all_strings(st['found'])
            || !['open', 'finale', 'done'].includes(st['stage'])) return false;
      }
    }
    if (gd.has(d, 'box') && !(WorldSave._count_map(d['box']) && Object.values(d['box']).every(v => v >= 0))) return false;
    if (!(WorldSave._count_map(d['stock']) && WorldSave._count_map(d['inventory']) && WorldSave._count_map(d['collection']))) return false;
    if (!WorldSave._count_map(d['income_carry'], true)) return false;
    if (!WorldSave._count_map(d['stats']) || !WorldSave._has(d['stats'], { cured: 'i', collected: 'i', mess_cleaned: 'i', all_clean: 'i' })) return false;
    if (!WorldSave._all_strings(d['goals_done']) || !WorldSave._all_strings(d['rooms_built'])) return false;
    if (!gd.is_empty(d['candidate']) && !WorldSave._valid_person(d['candidate'])) return false;
    for (const pr of d['proposals']) {
      if (!WorldSave._has(pr, { id: 'i', person: 'd', savings: 'i', expires_at: 'i' })
          || !WorldSave._valid_person(pr['person'])) return false;
      if (gd.has(pr, 'for') && !(WorldSave._is_whole(pr['for']) && gd.float(pr['for']) > 0.0)) return false;
    }
    if (gd.has(d, 'birth_blocked') && !WorldSave._is_bool(d['birth_blocked'])) return false;
    if (gd.has(d, 'weather') && !WorldSave._has(d['weather'], { season: 's', now: 's', slot: 'i', wet_until: 'i' })) return false;
    if (gd.has(d, 'clean_paid_day') && !WorldSave._is_whole(d['clean_paid_day'])) return false;
    if (gd.has(d, 'festival') && typeof d['festival'] !== 'string') return false;
    if (gd.has(d, 'dishes')) {  // optional: only while food is out
      if (!TYPE_ARRAY(d['dishes'])) return false;
      for (const dd of d['dishes']) {
        if (!WorldSave._has(dd, {
          uid: 'i', type: 's', object_uid: 'i', room: 's', x: 'i', y: 'i',
          portions: 'i', expires_at: 'i',
        })) return false;
      }
    }
    if (gd.has(d, 'pets')) {  // optional: only once an animal came to the house
      if (!TYPE_ARRAY(d['pets'])) return false;
      for (const pet of d['pets']) {
        if (!WorldSave._valid_pet(pet)) return false;
      }
    }
    if (gd.has(d, 'pet_offer') && !(TYPE_DICT(d['pet_offer']) && (gd.is_empty(d['pet_offer'])
        || WorldSave._has(d['pet_offer'], { kind: 's', given: 's', age: 'n', expires_at: 'i' })))) return false;
    if (gd.has(d, 'pet_saved')) {
      if (!TYPE_DICT(d['pet_saved'])) return false;
      for (const k of Object.keys(d['pet_saved'])) {
        if (!(WorldSave._is_str(k) && WorldSave._is_num(d['pet_saved'][k]) && gd.float(d['pet_saved'][k]) >= 0.0)) return false;
      }
    }
    if (gd.has(d, 'pet_buyer') && !(TYPE_DICT(d['pet_buyer']) && (gd.is_empty(d['pet_buyer'])
        || WorldSave._has(d['pet_buyer'], { pet: 'i', price: 'i', expires_at: 'i' })))) return false;
    if (gd.has(d, 'pet_grief_until') && !(WorldSave._is_whole(d['pet_grief_until']) && gd.float(d['pet_grief_until']) >= 0.0)) return false;
    if (gd.has(d, 'letters') && !WorldSave._valid_letters(d['letters'])) return false;
    if (gd.has(d, 'market') && !WorldSave._valid_market(d['market'])) return false;
    // The uid counter must lie above every uid in use, or new things would collide.
    let top = 0;
    for (const key of ['people', 'objects', 'messes', 'collectibles']) {
      for (const e of d[key]) top = gd.maxi(top, gd.int(e['uid']));
    }
    for (const pr of d['proposals']) top = gd.maxi(top, gd.int(pr['id']));
    for (const dd of gd.get(d, 'dishes', [])) top = gd.maxi(top, gd.int(dd['uid']));
    for (const pet of gd.get(d, 'pets', [])) top = gd.maxi(top, gd.int(pet['uid']));
    return gd.int(d['next_uid']) > top;
  }

  // Saved letters: {list, next, minor_at}, every letter well-formed and numbered below `next`.
  static _valid_letters(ld) {
    if (!WorldSave._has(ld, { list: 'a', next: 'i', minor_at: 'i' })) return false;
    for (const l of ld['list']) {
      if (!WorldSave._has(l, {
        id: 'i', t: 'i', kind: 's', template: 's', from: 'i', about: 'i',
        writer: 's', hand: 's', text: 's', sign: 's', choices: 'a', answer: 'i', read: 'b',
      })) return false;
      if (gd.int(l['id']) >= gd.int(ld['next'])) return false;
      for (const ch of l['choices']) {
        if (!WorldSave._has(ch, { label: 's', effect: 'd' }) || !WorldSave._valid_effect(ch['effect'])) return false;
      }
    }
    return true;
  }

  // A letter choice's effect: a known type with the fields that type acts on.
  static _valid_effect(e) {
    if (!WorldSave._has(e, { type: 's' }) || !gd.has(LetterSystem.EFFECTS, gd.str(e['type']))) return false;
    switch (gd.str(e['type'])) {
      case 'mood':
        return WorldSave._has(e, { person: 'i', amount: 'n' });
      case 'wish_keep':
        return WorldSave._has(e, { person: 'i', wish: 's', amount: 'n', hours: 'n' });
      case 'wish_drop':
        return WorldSave._has(e, { person: 'i', wish: 's', amount: 'n' });
      case 'answer_proposal':
        return WorldSave._has(e, { proposal: 'i', accept: 'b' });
      case 'change_track':
        return WorldSave._has(e, { person: 'i', from: 's', track: 's' });
      case 'money':
        return WorldSave._has(e, { amount: 'i' });
    }
    return true;
  }

  // A saved letter with the exact types the live one has. effect 的 amount / hours 在非 "money" 时是 float。
  static _letter(l) {
    const out = WorldSave._ints(l, ['id', 't', 'from', 'about', 'answer']);
    const choices = [];
    for (const ch of l['choices']) {
      const e = gd.duplicate(ch['effect'], true);
      for (const k of ['person', 'proposal']) {
        if (gd.has(e, k)) e[k] = gd.int(e[k]);
      }
      if (gd.str(e['type']) === 'money') {
        e['amount'] = gd.int(e['amount']);
      } else {
        for (const k of ['amount', 'hours']) {
          if (gd.has(e, k)) e[k] = gd.float(e[k]);
        }
      }
      choices.push({ label: gd.str(ch['label']), effect: e });
    }
    out['choices'] = choices;
    return out;
  }

  // A saved pet: its keys with the right types; the optional ones in range.
  static _valid_pet(p) {
    if (!WorldSave._has(p, {
      uid: 'i', kind: 's', given: 's', age: 'n', lifespan: 'n', alive: 'b',
      state: 's', needs: 'd', sick: 'b', current: 'd', last_action: 's', wish: 'd',
      wish_last: 's', thanks_until: 'i', hungry_s: 'i', lonely_s: 'i', away_since: 'i',
      how: 's', came_at: 'i', cause: 's', died_at: 'i',
    })) return false;
    if (!['home', 'away'].includes(p['state'])) return false;
    for (const k of Object.keys(p['needs'])) {
      if (!(WorldSave._is_str(k) && WorldSave._is_num(p['needs'][k]))) return false;
    }
    if (!(gd.is_empty(p['wish']) || WorldSave._has(p['wish'], { id: 's', expires_at: 'i' }))) return false;
    if (gd.has(p, 'done_at') && !WorldSave._count_map(p['done_at'])) return false;
    if (gd.has(p, 'weight') && !(WorldSave._is_num(p['weight']) && gd.float(p['weight']) >= 0.0)) return false;
    if (gd.has(p, 'young_at') && !(WorldSave._is_whole(p['young_at']) && gd.float(p['young_at']) >= 0.0)) return false;
    const c = p['current'];
    if (!gd.is_empty(c) && !WorldSave._has(c, { action: 's', remaining_s: 'i' })) return false;
    for (const k of ['object_uid', 'follow', 'mess']) {
      if (gd.has(c, k) && !WorldSave._is_whole(c[k])) return false;
    }
    return !gd.has(c, 'room') || WorldSave._is_str(c['room']);
  }

  // --- pack references: run on well-shaped data; a miss means the pack's content changed ---

  // True when every pack id the save refers to still exists (and every need the pack has
  // is in each saved person).
  static _ids_known(pack, d) {
    const persons = gd.duplicate(d['people']);
    if (!gd.is_empty(d['candidate'])) persons.push(d['candidate']);
    for (const pr of d['proposals']) persons.push(pr['person']);
    for (const p of persons) {
      if (!WorldSave._person_ids_known(pack, p)) return false;
    }
    for (const o of d['objects']) {
      if (!(gd.has(pack.object_types, o['type']) && gd.has(pack.rooms, o['room']))) return false;
    }
    for (const m of d['messes']) {
      if (!(gd.has(pack.mess_types, m['type']) && gd.has(pack.rooms, m['room']))) return false;
    }
    for (const c of d['collectibles']) {
      if (!gd.has(pack.rooms, c['room'])) return false;
      if (gd.has(c, 'story')) {
        if (gd.is_empty(StorySystem.fragment(pack, c['story'], c['type']))) return false;
      } else if (!gd.has(pack.collectibles, c['type'])) {
        return false;
      }
    }
    const sd = gd.get(d, 'stories', {});
    for (const sid of Object.keys(sd)) {
      if (!gd.has(pack.stories, sid)) return false;
      for (const f of sd[sid]['found']) {
        if (gd.is_empty(StorySystem.fragment(pack, sid, f))) return false;
      }
    }
    for (const pet of gd.get(d, 'pets', [])) {
      if (!WorldSave._pet_ids_known(pack, pet)) return false;
    }
    if (!gd.is_empty(gd.get(d, 'pet_offer', {})) && !gd.has(pack.pets, d['pet_offer']['kind'])) return false;
    return WorldSave._keys_in(d['inventory'], pack.items) && WorldSave._keys_in(d['collection'], pack.collectibles)
        && WorldSave._keys_in(gd.get(d, 'box', {}), pack.collectibles)
        && WorldSave._all_in(d['rooms_built'], pack.rooms) && WorldSave._all_in(d['goals_done'], pack.goals);
  }

  // A person from a save written before the pack gained a need gets it at its `start`.
  static _gain_needs(pack, p) {
    for (const nid of Object.keys(pack.needs)) {
      if (!gd.has(p.needs, nid)) p.needs[nid] = gd.float(pack.needs[nid]['start']);
    }
    return p;
  }

  // A need the pack no longer has is a change; one it gained is filled in (`_gain_needs`).
  static _person_ids_known(pack, p) {
    if (!WorldSave._keys_in(p['needs'], pack.needs)) return false;
    if (!WorldSave._keys_in(p['habits'], pack.actions)) return false;
    if (p['track'] !== '' && !gd.has(pack.livelihoods, p['track'])) return false;
    if (p['illness'] !== '' && !gd.has(pack.illnesses, p['illness'])) return false;
    if (p['last_action'] !== '' && !gd.has(pack.actions, p['last_action'])) return false;
    if (gd.has(p, 'recent_actions') && !WorldSave._all_in(p['recent_actions'], pack.actions)) return false;
    if (gd.has(p, 'childhood') && !WorldSave._keys_in(p['childhood'], pack.actions)) return false;
    if (gd.has(p['current'], 'room') && !gd.has(pack.rooms, p['current']['room'])) return false;
    if (gd.has(p, 'wish') && !gd.is_empty(p['wish']) && !gd.has(pack.wishes, p['wish']['id'])) return false;
    return gd.is_empty(p['current']) || gd.has(pack.actions, p['current']['action']);
  }

  static _pet_ids_known(pack, p) {
    if (!gd.has(pack.pets, p['kind'])) return false;
    const ids = {};
    for (const n of PetSystem.need_list(pack)) ids[gd.str(gd.get(n, 'id', ''))] = true;
    if (!(WorldSave._keys_in(p['needs'], ids) && WorldSave._keys_in(ids, p['needs']))) return false;
    const acts = {};
    for (const a of gd.get(pack.pets[p['kind']], 'actions', [])) acts[gd.str(gd.get(a, 'id', ''))] = true;
    const wishes = {};
    for (const w of gd.get(pack.pets[p['kind']], 'wishes', [])) wishes[gd.str(gd.get(w, 'id', ''))] = true;
    if (p['last_action'] !== '' && !gd.has(acts, p['last_action'])) return false;
    if (!gd.is_empty(p['current']) && !gd.has(acts, p['current']['action'])) return false;
    if (gd.has(p['current'], 'room') && !gd.has(pack.rooms, p['current']['room'])) return false;
    return gd.is_empty(p['wish']) || gd.has(wishes, p['wish']['id']);
  }

  static _keys_in(d, ids) {
    for (const k of Object.keys(d)) {
      if (!gd.has(ids, k)) return false;
    }
    return true;
  }

  static _all_in(a, ids) {
    for (const v of a) {
      if (!gd.has(ids, v)) return false;
    }
    return true;
  }

  // Rooms may change size between versions of a pack. Furniture that no longer fits where it
  // stood moves to the first free spot of the same room (row by row); fixed furniture that
  // does not fit is dropped, and anything else that fits nowhere in its room is sold back at
  // full price. Messes move inside the room.
  static _fit_to_rooms(w) {
    const keep = [];
    const moved = [];
    for (const o of w.objects) {
      if (WorldSave._fits_here(w, o, keep)) keep.push(o);
      else moved.push(o);
    }
    w.objects = keep;
    for (const o of moved) {
      if (HouseSystem.is_fixed(w, gd.str(o['type']))) continue;
      const r = w.pack.rooms[o['room']];
      let placed = false;
      const rh = gd.int(r['h']);
      const rw = gd.int(r['w']);
      for (let y = 0; y < rh; y++) {
        for (let x = 0; x < rw; x++) {
          if (!placed && HouseSystem.can_place(w, gd.str(o['type']), gd.str(o['room']), x, y) === '') {
            o['x'] = x;
            o['y'] = y;
            w.objects.push(o);
            placed = true;
          }
        }
      }
      if (!placed) w.money += gd.int(w.pack.object_types[o['type']]['price']);
    }
    for (const m of w.messes) WorldSave._clamp_into_room(w.pack, m);
  }

  // Whether `o` still lies inside its room and clear of the pieces in `placed`.
  static _fits_here(w, o, placed) {
    const t = w.pack.object_types[o['type']];
    const r = w.pack.rooms[o['room']];
    const x = gd.int(o['x']);
    const y = gd.int(o['y']);
    if (x < 0 || y < 0 || x + gd.int(t['w']) > gd.int(r['w']) || y + gd.int(t['h']) > gd.int(r['h'])) return false;
    for (const q of placed) {
      if (q['room'] !== o['room']) continue;
      const qt = w.pack.object_types[q['type']];
      if (x < gd.int(q['x']) + gd.int(qt['w']) && gd.int(q['x']) < x + gd.int(t['w'])
          && y < gd.int(q['y']) + gd.int(qt['h']) && gd.int(q['y']) < y + gd.int(t['h'])) return false;
    }
    return true;
  }

  // Moves a mess or a thing lying about back inside its room when the room shrank.
  static _clamp_into_room(pack, e) {
    const r = pack.rooms[e['room']];
    e['x'] = gd.clampi(gd.int(e['x']), 0, gd.int(r['w']) - 1);
    e['y'] = gd.clampi(gd.int(e['y']), 0, gd.int(r['h']) - 1);
  }
}
