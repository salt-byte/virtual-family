// 照译 game/kernel/sim/pet_system.gd
// Animals of the household (only with a pets.json and the pack's `pets` config). A kind in
// pets.json says what the animal is called, what it costs, how fast its needs drain, where
// it likes to be and what it does there (its own small action table), what it wishes for
// and what good it does while it is well kept (`perks`). The `pets` config names the needs
// every pet has (`needs`, like needs.json) and which of them is food, fondness, cleanliness
// and health (`food_need`, `love_need`, `clean_need`, `health_need`), plus the rules below.
//
// - A pet comes by `buy_pet` (its kind's `price`; a kind with a `perch` needs an object of
//   that type in the house first and does everything there), or as a stray at the gate: once
//   per game hour (once the house is lived in: `adopted_once`) with `stray_chance_per_hour`
//   a `stray` kind turns up (`world.pet_offer`)
//   and waits `stray_ttl_hours` for `answer_stray`. At most `max` pets live at home.
// - Its needs drain by its kind's `drains` per hour. People look after it with actions that
//   name a `pet` target (see `AutonomySystem`); the player can drag someone onto it or use an
//   item with a `pet` field on it.
// - At or below `run_below` food or fondness for `run_after_hours`, it runs away; children
//   (`grief`) are sad for a while. Away, it may come back by itself after
//   `come_back_after_hours` (`come_back_chance_per_hour`); after `gone_after_hours` it is
//   gone for good ("lost").
// - It falls ill with `illness_chance_per_day` (times `dirty_illness_factor` while its
//   cleanliness is below `dirty_below`); ill, its health drains `sick_drain_per_hour` until a
//   cure (an item or an action that `cures`) or death ("illness"). It dies of old age at its
//   lifespan. Pets age `age_rate` times as fast as people (their years are their own).
// - Well kept (`content`: at home, healthy, food and fondness at least `content_above`) it
//   cheers the people of `cheer.stages` and does its kind's `perks`: `guard` lengthens how
//   long things lie about before they are carried off, `save` gives back a share of a stock
//   whenever some is used up.
// - While the player is away nothing harsh happens: no running away (the clocks stand
//   still), no new strays, wishes or grief, and needs (health too) stay at least at
//   `offline_need_floor`. Ageing goes on, so a pet may die of old age.
// - Pace: a pet's own actions run on `pets.action_speed` while someone may be watching and
//   on `pets.offline_action_speed` during a catch-up (nobody sees it, and fewer choices cost
//   less). An action's `needs` and `mess.chance` are what it does at `pets.effect_speed`
//   (default: the pace it runs at), scaled by effect_speed / pace so the effect per hour does
//   not depend on the pace; actions limited by the clock (`every_hours`), by what lies about
//   (`scraps`) or by what happens (`on`) do their full amount each time.
// - Reactions: an action with `on` ("back": someone came home from an outing; "dragged": the
//   player set someone down) is never chosen on its own. When that happens a pet at home that
//   is awake to it (its `hours`, not sick, not held, not showing its joy) drops what it is
//   doing with the action's `chance` and does it: in its `rooms`, or (`follows` "who") after
//   that person. `follows` "anyone" trails a person at home who is not a baby.
// - Wishes with `below` ({need: line}) are not drawn by chance: one comes up by itself once
//   that need is below its line (a hungry animal calling for food) and goes again, without
//   any penalty, once it is back above.
// - A kind with a `livestock` block is kept for what it gives: see `LivestockSystem`.
// Dead and lost pets stay in `world.pets` (alive false) as the household's record.
import * as gd from './gd.js';
import { Commands } from './commands.js';
import { EconomySystem } from './economy_system.js';
import { Pet } from './pet.js';
import { LivestockSystem } from './livestock_system.js';
import { AutonomySystem } from './autonomy_system.js';
import { WeatherSystem } from './weather_system.js';
import { OutingSystem } from './outing_system.js';
import { MessSystem } from './mess_system.js';
import { WishSystem } from './wish_system.js';

export class PetSystem {
  static enabled(pack) {
    if (gd.is_empty(pack.pets)) {
      return false;
    }
    const c = pack.cfg('pets');
    return gd.isDict(c) && Array.isArray(gd.get(c, 'needs'));
  }

  static cfg(pack) {
    const c = pack.cfg('pets');
    return gd.isDict(c) ? c : {};
  }

  // The `pets.needs` entries ([] with pets off).
  static need_list(pack) {
    const n = gd.get(PetSystem.cfg(pack), 'needs', []);
    return Array.isArray(n) ? n : [];
  }

  static _num(c, key, d) {
    const v = gd.get(c, key, d);
    return (typeof v === 'number') ? v : d;
  }

  // The pet need playing `role` ("food_need", "love_need", "clean_need", "health_need"); "".
  static role(pack, which) {
    return gd.str(gd.get(PetSystem.cfg(pack), which, ''));
  }

  static kind_of(pack, pet) {
    return gd.get(pack.pets, pet.kind, {});
  }

  // The pet action with this id ({} when unknown), looked up over every kind.
  static action(pack, id) {
    if (gd.is_empty(pack.pet_actions)) {
      for (const k of Object.values(pack.pets)) {
        for (const a of gd.get(k, 'actions', [])) {
          if (gd.isDict(a)) {
            pack.pet_actions[gd.str(gd.get(a, 'id', ''))] = a;
          }
        }
      }
    }
    return gd.get(pack.pet_actions, id, {});
  }

  static find(world, uid) {
    for (const p of world.pets) {
      if (p.uid === uid) {
        return p;
      }
    }
    return null;
  }

  // How many pets live at home now (livestock not counted: they have their pens).
  static at_home(world) {
    let n = 0;
    for (const p of world.pets) {
      if (p.home() && !LivestockSystem.is_livestock(world.pack, p.kind)) {
        n += 1;
      }
    }
    return n;
  }

  // The kinds of pet at home as ",kind,kind," (pets list order, each once), each need a pet
  // of that kind has below `care_below` as "kind.need,", and "!" at the end while one of them
  // is ill; "" when none is home. Care actions are filtered by it (see
  // `AutonomySystem._pet_fits`): one that gives no need that is low now waits.
  static home_key(world) {
    PetSystem._cache(world);
    return world._pet_cache[2];
  }

  // Fills `world._pet_cache` for this step (pets only change between steps or by being added):
  // [now, pets size, `home_key`, `room_now`, then what the key was last put together from].
  static _cache(world) {
    const c = world._pet_cache;
    if (c[0] === world.now && c[1] === world.pets.length) {
      return;
    }
    c[0] = world.now;
    c[1] = world.pets.length;
    // The key only changes when a pet comes home or leaves, falls ill or gets well, or one of
    // its needs crosses `care_below`: those are read into `sig`, and the key is put together
    // again only when they differ from last time.
    const line = PetSystem._num(PetSystem.cfg(world.pack), 'care_below', 101.0);
    const sig = [];  // PackedByteArray
    for (const p of world.pets) {
      if (p.home()) {
        sig.push(p.sick ? 2 : 1);
        sig.push(gd.size(p.needs) & 0xff);
        for (const n of Object.keys(p.needs)) {
          sig.push(gd.float(p.needs[n]) < line ? 1 : 0);
        }
      } else {
        sig.push(0);
      }
    }
    while (c.length < 7) c.push(null);   // c.resize(7)
    // c[4] 起初是 null：null != PackedByteArray 为真；c[6] 用 is_same（同一个数组对象）
    if (!gd.eq(c[4], sig) || c[5] !== line || c[6] !== world.pets) {
      c[2] = PetSystem._home_key(world, line);
      c[4] = sig;
      c[5] = line;
      c[6] = world.pets;
    }
    c[3] = null;  // `room_now` works it out when first asked for in this step
  }

  static _home_key(world, line) {
    let key = '';
    let ill = false;
    for (const p of world.pets) {
      if (p.home()) {
        if (!key.includes(',' + p.kind + ',')) {
          key += (key === '' ? ',' : '') + p.kind + ',';
        }
        for (const n of Object.keys(p.needs)) {
          const part = p.kind + '.' + gd.str(n) + ',';
          if (gd.float(p.needs[n]) < line && !key.includes(',' + part)) {
            key += part;
          }
        }
        ill = ill || p.sick;
      }
    }
    return key + ((ill && key !== '') ? '!' : '');
  }

  // Pet need id -> the most any pet at home lacks of it (100 - its value), plus "" -> 1 so the
  // result is never empty. Worked out on its first use in a step; within a step pets' needs
  // only rise (people looking after them), so it stays a bound for `gain_bound`.
  static room_now(world) {
    PetSystem._cache(world);
    const c = world._pet_cache;
    if (c[3] === null || c[3] === undefined) {
      c[3] = PetSystem._room_now(world);
    }
    return c[3];
  }

  static _room_now(world) {
    const out = { '': 1.0 };
    for (const p of world.pets) {
      if (p.home()) {
        for (const n of Object.keys(p.needs)) {
          out[n] = Math.max(gd.float(gd.get(out, n, 0.0)), 100.0 - gd.float(p.needs[n]));
        }
      }
    }
    return out;
  }

  // The most a care action giving `ids` by `gains` (curing, with `cures`) can score for any pet
  // at home, by `room_now`: never below what `best_target` finds.
  static gain_bound(world, ids, gains, cures, room) {
    let g = 0.0;
    for (let k = 0; k < ids.length; k++) {
      const r = gd.float(gd.get(room, ids[k], 0.0));
      g += Math.min(gains[k], r) * r / 100.0;
    }
    if (cures) {
      g += PetSystem._num(PetSystem.cfg(world.pack), 'cure_gain', 50.0);
    }
    return g;
  }

  // True when a pet of `kind` lives at home.
  static has_kind(world, kind) {
    for (const p of world.pets) {
      if (p.home() && p.kind === kind) {
        return true;
      }
    }
    return false;
  }

  // At home, healthy, and its food and fondness at least `content_above`.
  static content(world, pet) {
    if (!pet.home() || pet.sick) {
      return false;
    }
    const line = PetSystem._num(PetSystem.cfg(world.pack), 'content_above', 50.0);
    for (const w of ['food_need', 'love_need']) {
      const n = PetSystem.role(world.pack, w);
      if (n !== '' && gd.float(gd.get(pet.needs, n, 0.0)) < line) {
        return false;
      }
    }
    return true;
  }

  // --- arrival ---

  // A new pet of `kind`, at home from now on; `how` is "bought" or "stray". `given` "" picks
  // a name from the kind's `names` that no living pet has.
  static add(world, kind, how, given = '', age = -1.0) {
    const k = world.pack.pets[kind];
    const p = new Pet();
    p.uid = world.next_uid();
    p.kind = kind;
    p.given = given !== '' ? given : PetSystem._pick_name(world, k);
    p.age = age >= 0.0 ? age : PetSystem._range(world, gd.get(k, 'age', [1, 2]));
    p.lifespan = PetSystem._range(world, gd.get(k, 'lifespan', [10, 14]));
    for (const n of PetSystem.need_list(world.pack)) {
      p.needs[gd.str(n['id'])] = gd.float(gd.get(n, 'start', 80));
    }
    p.how = how;
    p.came_at = world.now;
    if (LivestockSystem.is_livestock(world.pack, kind)) {
      LivestockSystem.on_added(world, p);
    }
    world.pets.push(p);
    world.emit('pet_arrived', { pet: p.uid, how: how });
    return p;
  }

  static _pick_name(world, k) {
    const names = gd.get(k, 'names', []).filter(n =>
      !world.pets.some(q => q.alive && q.given === gd.str(n)));
    if (names.length === 0) {
      return gd.str(gd.get(k, 'name', ''));
    }
    return gd.str(world.rng.pick(names));
  }

  static _range(world, r) {
    if (!Array.isArray(r) || r.length !== 2) {
      return 1.0;
    }
    return gd.float(r[0]) + world.rng.randf() * (gd.float(r[1]) - gd.float(r[0]));
  }

  // "" when a pet of `kind` may come to live here now, else why not.
  static can_take(world, kind) {
    if (!PetSystem.enabled(world.pack) || !gd.has(world.pack.pets, kind)) {
      return 'no_pet_kind';
    }
    if (LivestockSystem.is_livestock(world.pack, kind)) {
      return LivestockSystem.can_take(world, kind);
    }
    if (PetSystem.at_home(world) >= Math.trunc(PetSystem._num(PetSystem.cfg(world.pack), 'max', 2.0))) {
      return 'too_many_pets';
    }
    const perch = gd.str(gd.get(world.pack.pets[kind], 'perch', ''));
    if (perch !== '' && !world.objects.some(o => o.type === perch)) {
      return 'no_perch';
    }
    return '';
  }

  // Command {type: "buy_pet", kind}.
  static buy(world, cmd) {
    const kind = gd.str(gd.get(cmd, 'kind', ''));
    const why = PetSystem.can_take(world, kind);
    if (why !== '') {
      return Commands.fail(why);
    }
    const price = gd.int(gd.get(world.pack.pets[kind], 'price', 0));
    if (price <= 0) {
      return Commands.fail('no_pet_kind');
    }
    if (!EconomySystem.spend(world, price)) {
      return Commands.fail('no_money');
    }
    const p = PetSystem.add(world, kind, 'bought');
    return Commands.success({ pet: p.uid });
  }

  // Command {type: "answer_stray", accept}: take in the animal at the gate, or shoo it off.
  static answer_stray(world, cmd) {
    if (gd.is_empty(world.pet_offer)) {
      return Commands.fail('no_stray');
    }
    const offer = world.pet_offer;
    if (!gd.bool(gd.get(cmd, 'accept', false))) {
      world.pet_offer = {};
      world.emit('stray_left', { kind: gd.str(offer['kind']) });
      return Commands.success();
    }
    const why = PetSystem.can_take(world, gd.str(offer['kind']));
    if (why !== '') {
      return Commands.fail(why);
    }
    world.pet_offer = {};
    const p = PetSystem.add(world, gd.str(offer['kind']), 'stray', gd.str(offer['given']), gd.float(offer['age']));
    return Commands.success({ pet: p.uid });
  }

  static _stray(world, c) {
    const _num = PetSystem._num;
    if (!gd.is_empty(world.pet_offer)) {
      if (world.now >= gd.int(world.pet_offer['expires_at'])) {
        const kind = gd.str(world.pet_offer['kind']);
        world.pet_offer = {};
        world.emit('stray_left', { kind: kind });
      }
      return;
    }
    if (world.offline || !world.adopted_once || PetSystem.at_home(world) >= Math.trunc(_num(c, 'max', 2.0))) {
      return;
    }
    const kinds = [];
    for (const id of Object.keys(world.pack.pets)) {
      if (gd.bool(gd.get(world.pack.pets[id], 'stray', false)) && !LivestockSystem.is_livestock(world.pack, gd.str(id))) {
        kinds.push(gd.str(id));
      }
    }
    if (kinds.length === 0 || !world.rng.chance(_num(c, 'stray_chance_per_hour', 0.0))) {
      return;
    }
    const kind = gd.str(world.rng.pick(kinds));
    const k = world.pack.pets[kind];
    // 字典字面量按书写顺序求值：先 given（_pick_name 可能抽随机数），再 age
    const given = PetSystem._pick_name(world, k);
    const age = PetSystem._range(world, gd.get(k, 'stray_age', gd.get(k, 'age', [1, 2])));
    world.pet_offer = {
      kind: kind, given: given,
      age: age,
      expires_at: world.now + Math.trunc(_num(c, 'stray_ttl_hours', 6.0) * 3600.0),
    };
    world.emit('stray_arrived', { kind: kind });
  }

  // --- every step ---

  static step(world, dt) {
    const _num = PetSystem._num;
    const hour_turned = world.now % 3600 < Math.trunc(dt);
    if (world.pets.length === 0 && !hour_turned) {
      return;  // nothing to do between the hourly looks for a stray
    }
    const pack = world.pack;
    // `enabled` and `cfg`, reading the config once (this runs on every step)
    if (gd.is_empty(pack.pets)) {
      return;
    }
    const cv = pack.cfg('pets');
    if (!(gd.isDict(cv) && Array.isArray(gd.get(cv, 'needs')))) {
      return;
    }
    const c = cv;
    if (hour_turned) {
      PetSystem._stray(world, c);
      if (gd.has(c, 'buyer')) {
        LivestockSystem.buyer_step(world, c);
      }
    }
    if (world.pets.length === 0) {
      return;
    }
    // Ageing, needs, illness, running off and wishes move once per game minute (on the step
    // that starts one, counting the whole minute); what the pet is doing moves every step.
    if (world.now % 60 < Math.trunc(dt)) {
      const md = Math.max(dt, 60.0);
      const age_step = md / (gd.float(pack.cfg('hours_per_year')) * 3600.0) * _num(c, 'age_rate', 1.0);
      const health = PetSystem.role(pack, 'health_need');
      let cheer = false;
      // 原文 for pet in world.pets：循环中 world.pets 不会增加（新生的在 flush 里加），按引用遍历即可
      for (const pet of world.pets) {
        if (!pet.alive) {
          continue;
        }
        pet.age += age_step;
        if (pet.state === 'away') {
          PetSystem._away_step(world, pet, c, hour_turned);
          continue;
        }
        const stock = LivestockSystem.is_livestock(pack, pet.kind);
        if (pet.age >= pet.lifespan && !(stock && world.offline)) {
          PetSystem.die(world, pet, 'old_age');
          continue;
        }
        PetSystem._needs_step(world, pet, c, md);
        if (pet.sick && gd.float(gd.get(pet.needs, health, 100.0)) <= 0.0) {
          PetSystem.die(world, pet, 'illness');
          continue;
        }
        if (stock) {
          if (LivestockSystem.minute(world, pet, md)) {
            continue;
          }
        } else if (PetSystem._neglect_step(world, pet, c)) {
          continue;
        }
        PetSystem._called_wish(world, pet);
        if (hour_turned) {
          PetSystem._wish_step(world, pet, c);
        } else if (!gd.is_empty(pet.wish) && world.now >= gd.int(pet.wish['expires_at'])) {
          PetSystem._wish_expire(world, pet, c);
        }
        if (!cheer && !stock && PetSystem.content(world, pet)) {
          cheer = true;
        }
      }
      LivestockSystem.flush(world);
      if (cheer) {
        PetSystem._cheer(world, c, md);
      }
      if (world.pet_grief_until > world.now) {
        PetSystem._grieve(world, c, md);
      }
    }
    for (const pet of world.pets) {
      if (!pet.home()) {
        continue;
      }
      if (pet.thanks_until > world.now || PetSystem.held(world, pet, null)) {
        // showing its joy, or being looked after: it keeps still
      } else if (!gd.is_empty(pet.current)) {
        PetSystem._progress(world, pet, dt);
        if (gd.is_empty(pet.current) && pet.thanks_until <= world.now) {
          PetSystem._choose(world, pet);  // straight on to the next thing, no step standing about
        }
      } else {
        PetSystem._choose(world, pet);
      }
    }
  }

  // True when someone other than `except` is looking after `pet` right now (`held_by`,
  // dropped once that person has moved on to something else).
  static held(world, pet, except) {
    if (pet.held_by < 0) {
      return false;
    }
    const q = world.person(pet.held_by);
    if (q === null || q === undefined || !q.alive || gd.int(gd.get(q.current, 'target_uid', -1)) !== pet.uid) {
      pet.held_by = -1;
      return false;
    }
    return q !== except;
  }

  // Sets every pet's `held_by` from what people are doing (after loading a save).
  static rebuild_held(world) {
    for (const q of world.people) {
      const t = gd.int(gd.get(q.current, 'target_uid', -1));
      if (!q.alive || t < 0) {
        continue;
      }
      const pet = PetSystem.find(world, t);
      if (pet !== null && !gd.is_empty(gd.get(gd.get(world.pack.actions, gd.str(q.current['action']), {}), 'pet', {}))) {
        pet.held_by = q.uid;
      }
    }
  }

  static _needs_step(world, pet, c, dt) {
    const _num = PetSystem._num;
    const pack = world.pack;
    const k = PetSystem.kind_of(pack, pet);
    const drains = gd.get(k, 'drains', {});
    for (const n of Object.keys(drains)) {
      if (gd.has(pet.needs, n)) {
        pet.needs[n] = gd.clampf(gd.float(pet.needs[n]) - gd.float(drains[n]) * dt / 3600.0, 0.0, 100.0);
      }
    }
    const health = PetSystem.role(pack, 'health_need');
    if (pet.sick) {
      if (health !== '' && gd.has(pet.needs, health)) {
        pet.needs[health] = gd.clampf(gd.float(pet.needs[health]) - _num(c, 'sick_drain_per_hour', 3.0) * dt / 3600.0, 0.0, 100.0);
      }
    } else {
      if (health !== '' && gd.has(pet.needs, health)) {
        pet.needs[health] = gd.clampf(gd.float(pet.needs[health]) + _num(c, 'heal_per_hour', 2.0) * dt / 3600.0, 0.0, 100.0);
      }
      let chance = _num(c, 'illness_chance_per_day', 0.0) / 86400.0 * dt;
      const clean = PetSystem.role(pack, 'clean_need');
      if (clean !== '' && gd.float(gd.get(pet.needs, clean, 100.0)) < _num(c, 'dirty_below', 30.0)) {
        chance *= _num(c, 'dirty_illness_factor', 1.0);
      }
      const ls = gd.get(k, 'livestock', {});
      chance *= _num(ls, 'illness_factor', 1.0);
      if (gd.has(ls, 'sick_when_hungry')) {
        const wt = gd.get(ls, 'weight', {});
        if (gd.float(gd.get(pet.needs, PetSystem.role(pack, 'food_need'), 100.0)) < _num(wt, 'hungry_below', 0.0)) {
          chance *= _num(ls, 'sick_when_hungry', 1.0);
        }
      }
      if (chance > 0.0 && world.rng.chance(chance)) {
        pet.sick = true;
        world.emit('pet_fell_ill', { pet: pet.uid });
      }
    }
    if (world.offline) {
      const floor_v = gd.float(pack.cfg('offline_need_floor'));
      for (const n of Object.keys(pet.needs)) {
        pet.needs[n] = Math.max(gd.float(pet.needs[n]), floor_v);
      }
    }
  }

  // Once a game minute: counts how long food and fondness have been at the run line and sends
  // the pet off when one of them has been there `run_after_hours`. True when it ran away.
  static _neglect_step(world, pet, c) {
    if (world.offline) {
      return false;  // the clocks stand still while the player is away
    }
    const line = PetSystem._num(c, 'run_below', 10.0);
    const food = PetSystem.role(world.pack, 'food_need');
    const love = PetSystem.role(world.pack, 'love_need');
    pet.hungry_s = (food !== '' && gd.float(gd.get(pet.needs, food, 100.0)) <= line) ? pet.hungry_s + 60 : 0;
    pet.lonely_s = (love !== '' && gd.float(gd.get(pet.needs, love, 100.0)) <= line) ? pet.lonely_s + 60 : 0;
    const after = Math.trunc(PetSystem._num(c, 'run_after_hours', 12.0) * 3600.0);
    if (pet.hungry_s < after && pet.lonely_s < after) {
      return false;
    }
    pet.state = 'away';
    pet.away_since = world.now;
    pet.current = {};
    pet.wish = {};
    pet.thanks_until = 0;
    world.emit('pet_ran_away', { pet: pet.uid, hungry: pet.hungry_s >= after });
    PetSystem._start_grief(world, c);
    return true;
  }

  static _away_step(world, pet, c, hour_turned) {
    const _num = PetSystem._num;
    const away = world.now - pet.away_since;
    if (pet.age >= pet.lifespan || away >= Math.trunc(_num(c, 'gone_after_hours', 96.0) * 3600.0)) {
      PetSystem.die(world, pet, 'lost');
      return;
    }
    if (!hour_turned || away < Math.trunc(_num(c, 'come_back_after_hours', 6.0) * 3600.0)) {
      return;
    }
    if (world.rng.chance(_num(c, 'come_back_chance_per_hour', 0.0))) {
      pet.state = 'home';
      pet.away_since = 0;
      pet.hungry_s = 0;
      pet.lonely_s = 0;
      const back = _num(c, 'come_back_at', 50.0);
      for (const w of ['food_need', 'love_need']) {
        const n = PetSystem.role(world.pack, w);
        if (n !== '' && gd.has(pet.needs, n)) {
          pet.needs[n] = Math.max(gd.float(pet.needs[n]), back);
        }
      }
      world.emit('pet_came_back', { pet: pet.uid });
    }
  }

  // Ends a pet's life (`cause`: "old_age", "illness", "lost"); it stays on the record.
  static die(world, pet, cause) {
    if (!pet.alive) {
      return;
    }
    pet.alive = false;
    pet.cause = cause;
    pet.died_at = world.now;
    pet.current = {};
    pet.wish = {};
    world.emit('pet_died', { pet: pet.uid, cause: cause });
    if (cause !== 'lost' && !LivestockSystem.is_livestock(world.pack, pet.kind)) {
      PetSystem._start_grief(world, PetSystem.cfg(world.pack));
    }
  }

  static _start_grief(world, c) {
    if (world.offline) {
      return;
    }
    const g = gd.get(c, 'grief', {});
    if (!gd.isDict(g) || gd.is_empty(g)) {
      return;
    }
    const need = gd.str(gd.get(g, 'need', ''));
    const stages = gd.get(g, 'stages', []);
    for (const p of world.people) {
      if (p.alive && gd.has(p.needs, need) && (stages.length === 0 || stages.includes(p.stage(world.pack)))) {
        p.needs[need] = gd.clampf(gd.float(p.needs[need]) - PetSystem._num(g, 'now', 0.0), 0.0, 100.0);
      }
    }
    world.pet_grief_until = world.now + Math.trunc(PetSystem._num(g, 'hours', 0.0) * 3600.0);
  }

  static _grieve(world, c, dt) {
    const g = gd.get(c, 'grief', {});
    if (!gd.isDict(g)) {
      return;
    }
    PetSystem._shift(world, g, -PetSystem._num(g, 'per_hour', 0.0) * dt / 3600.0);
  }

  static _cheer(world, c, dt) {
    const ch = gd.get(c, 'cheer', {});
    if (!gd.isDict(ch) || gd.is_empty(ch)) {
      return;
    }
    PetSystem._shift(world, ch, PetSystem._num(ch, 'per_hour', 0.0) * dt / 3600.0);
  }

  // Moves `g.need` of the living people of `g.stages` by `by`.
  static _shift(world, g, by) {
    if (by === 0.0) {
      return;
    }
    const need = gd.str(gd.get(g, 'need', ''));
    const stages = gd.get(g, 'stages', []);
    const floor_v = gd.float(world.pack.cfg('offline_need_floor'));
    for (const p of world.people) {
      if (!p.alive || !gd.has(p.needs, need)) {
        continue;
      }
      if (stages.length > 0 && !stages.includes(p.stage(world.pack))) {
        continue;
      }
      let v = gd.clampf(gd.float(p.needs[need]) + by, 0.0, 100.0);
      if (world.offline && by < 0.0) {
        v = Math.max(v, Math.min(floor_v, gd.float(p.needs[need])));
      }
      p.needs[need] = v;
    }
  }

  // --- the pet's own doings ---

  // The rooms `a` may happen in that are built ([] for none or when it names none).
  static _rooms_for(world, a) {
    const rooms = gd.get(a, 'rooms', []);
    return rooms.filter(r => world.rooms_built.includes(r));
  }

  // The first object of `type` in the house ({} for none).
  static _object_of(world, type) {
    for (const o of world.objects) {
      if (o.type === type) {
        return o;
      }
    }
    return {};
  }

  // The object an action of this pet happens at: the action's own `object`, else its kind's
  // `perch` when the action names no rooms ("" when neither).
  static _object_type(pet_kind, a) {
    let t = gd.str(gd.get(a, 'object', ''));
    if (t === '' && gd.get(a, 'rooms', []).length === 0 && gd.str(gd.get(a, 'follows', '')) === ''
        && gd.str(gd.get(a, 'scraps', '')) === '') {
      t = gd.str(gd.get(pet_kind, 'perch', ''));
    }
    return t;
  }

  // What `pet` could start now: [[action, score, extra]] where extra holds the place.
  static _options(world, pet) {
    const out = [];
    const k = PetSystem.kind_of(world.pack, pet);
    const hour = world.local_hour();
    // Carrying young, a kind that broods does only that (see `LivestockSystem`).
    const brooding = pet.young_at > 0 && gd.get(k, 'actions', []).some(x => gd.bool(gd.get(x, 'brood', false)));
    for (const a of gd.get(k, 'actions', [])) {
      const sick_only = gd.bool(gd.get(a, 'sick', false));
      if (sick_only !== pet.sick || gd.str(gd.get(a, 'on', '')) !== '') {
        continue;
      }
      if (gd.bool(gd.get(a, 'brood', false)) !== brooding) {
        continue;
      }
      const hours = gd.get(a, 'hours', []);
      if (hours.length > 0 && !AutonomySystem._in_hours(hour, hours)) {
        continue;
      }
      const wx = gd.get(a, 'weather', []);
      if (wx.length > 0 && !wx.includes(world.weather)) {
        continue;
      }
      if (gd.bool(gd.get(a, 'wet', false)) && !WeatherSystem.wet(world)) {
        continue;
      }
      const above = gd.get(a, 'above', {});
      let low = false;
      for (const n of Object.keys(above)) {
        if (gd.float(gd.get(pet.needs, n, 0.0)) < gd.float(above[n])) {
          low = true;
        }
      }
      if (low) {
        continue;
      }
      const every = gd.float(gd.get(a, 'every_hours', 0));
      if (every > 0.0 && gd.has(pet.done_at, gd.str(a['id'])) && world.now - gd.int(pet.done_at[gd.str(a['id'])]) < Math.trunc(every * 3600.0)) {
        continue;
      }
      const extra = {};
      const type = PetSystem._object_type(k, a);
      if (type !== '') {
        const o = PetSystem._object_of(world, type);
        if (gd.is_empty(o)) {
          continue;
        }
        extra['object_uid'] = gd.int(o.uid);
      } else if (gd.get(a, 'rooms', []).length > 0) {
        const built = PetSystem._rooms_for(world, a);
        if (built.length === 0) {
          continue;
        }
        extra['rooms'] = built;
      }
      const follows = gd.str(gd.get(a, 'follows', ''));
      if (follows !== '') {
        const who = PetSystem._followable(world, follows);
        if (who.length === 0) {
          continue;
        }
        extra['follow'] = who;
      }
      const scraps = gd.str(gd.get(a, 'scraps', ''));
      if (scraps !== '') {
        let m = -1;
        for (const ms of world.messes) {
          if (ms.type === scraps && !gd.truthy(gd.get(ms, 'licked', false))) {
            m = gd.int(ms.uid);
            break;
          }
        }
        if (m < 0) {
          continue;
        }
        extra['mess'] = m;
      }
      let gain = 0.0;
      const needs = gd.get(a, 'needs', {});
      for (const n of Object.keys(needs)) {
        if (gd.has(pet.needs, n) && gd.float(needs[n]) > 0.0) {
          const room = 100.0 - gd.float(pet.needs[n]);
          gain += Math.min(gd.float(needs[n]), room) * room / 100.0;
        }
      }
      let s = gd.float(gd.get(a, 'base', 1)) + gain;
      if (gd.str(gd.get(a, 'id', '')) === pet.last_action) {
        s *= 0.2;
      }
      if (s > 0.0) {
        out.push([a, s, extra]);
      }
    }
    return out;
  }

  // The people a pet may trail after for `follows`: a stage id, or "anyone" (at home, not a
  // baby).
  static _followable(world, follows) {
    if (follows !== 'anyone') {
      return world.people.filter(q => q.alive && q.stage(world.pack) === follows);
    }
    return world.people.filter(q => q.alive && q.stage(world.pack) !== 'baby'
        && !OutingSystem.away(world, q));
  }

  static _choose(world, pet) {
    const opts = PetSystem._options(world, pet);
    if (opts.length === 0) {
      return;
    }
    const weights = opts.map(o => o[1]);
    const pick = world.rng.weighted_pick(opts, weights);
    const a = pick[0];
    const extra = pick[2];
    pet.current = { action: gd.str(a['id']), remaining_s: PetSystem.duration_s(world, a) };
    if (world.offline) {
      pet.current['slow'] = true;
    }
    if (gd.has(extra, 'object_uid')) {
      pet.current['object_uid'] = gd.int(extra['object_uid']);
    }
    if (gd.has(extra, 'rooms')) {
      pet.current['room'] = gd.str(world.rng.pick(extra['rooms']));
    }
    if (gd.has(extra, 'follow')) {
      pet.current['follow'] = gd.int(world.rng.pick(extra['follow']).uid);
    }
    if (gd.has(extra, 'mess')) {
      pet.current['mess'] = gd.int(extra['mess']);
    }
  }

  // Real seconds a pet's action takes: `duration_min` on the pets' own fast clock
  // (`pace`), in whole steps (at least one).
  static duration_s(world, a, offline = world.offline) {
    const s = Math.ceil(gd.float(a['duration_min']) * 60.0 / PetSystem.pace(world, offline) - 1e-9);
    return Math.max(Math.ceil(s / world.step_s), 1) * world.step_s;
  }

  // The pets' action speed: `pets.action_speed` (else the pack's `action_speed`), during a
  // catch-up `pets.offline_action_speed` (else the same).
  static pace(world, offline = world.offline) {
    const c = PetSystem.cfg(world.pack);
    let speed = PetSystem._num(c, 'action_speed', gd.float(world.pack.cfg('action_speed')));
    if (offline) {
      speed = PetSystem._num(c, 'offline_action_speed', speed);
    }
    return Math.max(speed, 1.0);
  }

  // The factor on an action's `needs` and `mess.chance` at the pace it ran at (see the top).
  static effect_factor(world, a) {
    if (gd.float(gd.get(a, 'every_hours', 0)) > 0.0 || gd.str(gd.get(a, 'scraps', '')) !== '' || gd.str(gd.get(a, 'on', '')) !== '') {
      return 1.0;
    }
    const sp = PetSystem.pace(world);
    return PetSystem._num(PetSystem.cfg(world.pack), 'effect_speed', sp) / sp;
  }

  static _progress(world, pet, dt) {
    const cur = pet.current;
    let rem = gd.int(cur['remaining_s']) - Math.trunc(dt);
    if (gd.has(cur, 'slow') && !world.offline) {
      // Begun during a catch-up at the slow pace: watched again, it takes no longer than
      // it would at the watched pace.
      gd.erase(cur, 'slow');
      const a0 = PetSystem.action(world.pack, gd.str(gd.get(cur, 'action', '')));
      if (!gd.is_empty(a0)) {
        rem = Math.min(rem, PetSystem.duration_s(world, a0));
      }
    }
    cur['remaining_s'] = rem;
    let done = rem <= 0;
    if (!done && gd.has(cur, 'follow')) {
      const q = world.person(gd.int(cur['follow']));
      done = q === null || q === undefined || !q.alive || OutingSystem.away(world, q);
    }
    if (!done) {
      return;
    }
    const a = PetSystem.action(world.pack, gd.str(gd.get(cur, 'action', '')));
    if (gd.is_empty(a)) {
      pet.current = {};
    } else {
      PetSystem._finish(world, pet, a);
    }
  }

  static _finish(world, pet, a) {
    let needs = gd.get(a, 'needs', {});
    const mess_uid = gd.int(gd.get(pet.current, 'mess', -1));
    if (mess_uid >= 0) {
      const m = MessSystem.find(world, mess_uid);
      if (gd.is_empty(m) || gd.truthy(gd.get(m, 'licked', false))) {
        needs = {};  // someone cleared it away first, or another pet got there
      } else {
        m['licked'] = true;
      }
    }
    const f = PetSystem.effect_factor(world, a);
    for (const n of Object.keys(needs)) {
      if (gd.has(pet.needs, n)) {
        pet.needs[n] = gd.clampf(gd.float(pet.needs[n]) + gd.float(needs[n]) * f, 0.0, 100.0);
      }
    }
    const mess = gd.get(a, 'mess', {});
    if (!gd.is_empty(mess) && world.rng.chance(Math.min(PetSystem._num(mess, 'chance', 0.0) * f, 1.0))) {
      MessSystem.spawn(world, gd.str(gd.get(mess, 'type', '')), PetSystem.room_of(world, pet));
    }
    const id = gd.str(a['id']);
    pet.current = {};
    pet.last_action = id;
    if (gd.float(gd.get(a, 'every_hours', 0)) > 0.0) {
      pet.done_at[id] = world.now;
    }
    PetSystem._wish_by_action(world, pet, id);
  }

  // Something happened that pets may react to (`what`: "back", "dragged"; `p` the person it
  // happened to): see "Reactions" at the top.
  static notice(world, what, p) {
    if (world.pets.length === 0 || p === null || p === undefined || !PetSystem.enabled(world.pack)) {
      return;
    }
    const hour = world.local_hour();
    for (const pet of world.pets) {
      if (!pet.home() || pet.sick || pet.thanks_until > world.now || PetSystem.held(world, pet, null)) {
        continue;
      }
      for (const a of gd.get(PetSystem.kind_of(world.pack, pet), 'actions', [])) {
        if (gd.str(gd.get(a, 'on', '')) !== what) {
          continue;
        }
        if (gd.str(gd.get(pet.current, 'action', '')) === gd.str(a['id'])) {
          break;  // already at it
        }
        const hours = gd.get(a, 'hours', []);
        if (hours.length > 0 && !AutonomySystem._in_hours(hour, hours)) {
          continue;
        }
        const rooms = PetSystem._rooms_for(world, a);
        if (gd.get(a, 'rooms', []).length > 0 && rooms.length === 0) {
          continue;
        }
        if (!world.rng.chance(PetSystem._num(a, 'chance', 1.0))) {
          break;
        }
        pet.current = { action: gd.str(a['id']), remaining_s: PetSystem.duration_s(world, a) };
        if (rooms.length > 0) {
          pet.current['room'] = gd.str(world.rng.pick(rooms));
        }
        if (gd.str(gd.get(a, 'follows', '')) === 'who') {
          pet.current['follow'] = p.uid;
        }
        world.emit('pet_reacted', { pet: pet.uid, action: gd.str(a['id']), person: p.uid });
        break;
      }
    }
  }

  // The room the pet is in by what it is doing ("" when it is idle about the house).
  static room_of(world, pet) {
    if (gd.has(pet.current, 'room')) {
      return gd.str(pet.current['room']);
    }
    if (gd.has(pet.current, 'object_uid')) {
      return gd.str(gd.get(world.object(gd.int(pet.current['object_uid'])), 'room', ''));
    }
    if (gd.has(pet.current, 'mess')) {
      return gd.str(gd.get(MessSystem.find(world, gd.int(pet.current['mess'])), 'room', ''));
    }
    return '';
  }

  // --- wishes ---

  static _wish_step(world, pet, c) {
    if (!gd.is_empty(pet.wish)) {
      if (world.now >= gd.int(pet.wish['expires_at'])) {
        PetSystem._wish_expire(world, pet, c);
      }
      return;
    }
    if (world.offline || pet.sick) {
      return;
    }
    const ws = gd.get(PetSystem.kind_of(world.pack, pet), 'wishes', []);
    const pool = ws.filter(w => gd.str(gd.get(w, 'id', '')) !== pet.wish_last && gd.is_empty(gd.get(w, 'below', {})));
    if (pool.length === 0 || !world.rng.chance(PetSystem._num(c, 'wish_chance_per_hour', 0.0))) {
      return;
    }
    const w = world.rng.pick(pool);
    pet.wish = { id: gd.str(w['id']), expires_at: world.now + Math.trunc(PetSystem._num(w, 'ttl_hours', 8.0) * 3600.0) };
    world.emit('pet_wish_formed', { pet: pet.uid, wish: gd.str(w['id']) });
  }

  // The wishes with `below` (see the top): one comes up while its need is below the line (in
  // place of a wish drawn by chance) and goes, quietly, once the need is back above it.
  static _called_wish(world, pet) {
    const ws = gd.get(PetSystem.kind_of(world.pack, pet), 'wishes', []);
    if (ws.length === 0) {
      return;
    }
    const held = gd.str(gd.get(pet.wish, 'id', ''));
    for (const w of ws) {
      const below = gd.get(w, 'below', {});
      if (gd.is_empty(below)) {
        continue;
      }
      let low = false;
      for (const n of Object.keys(below)) {
        if (gd.float(gd.get(pet.needs, n, 100.0)) < gd.float(below[n])) {
          low = true;
        }
      }
      const id = gd.str(gd.get(w, 'id', ''));
      if (held === id) {
        if (!low) {
          pet.wish = {};
          world.emit('pet_wish_dropped', { pet: pet.uid, wish: id });
        }
        return;
      }
      if (low && !world.offline && !pet.sick && (held === '' || gd.is_empty(gd.get(PetSystem.wish_of(world, pet), 'below', {})))) {
        pet.wish = { id: id, expires_at: world.now + Math.trunc(PetSystem._num(w, 'ttl_hours', 8.0) * 3600.0) };
        world.emit('pet_wish_formed', { pet: pet.uid, wish: id });
        return;
      }
    }
  }

  static _wish_expire(world, pet, c) {
    const id = gd.str(pet.wish['id']);
    pet.wish = {};
    pet.wish_last = id;
    const love = PetSystem.role(world.pack, 'love_need');
    if (!world.offline && love !== '' && gd.has(pet.needs, love)) {
      pet.needs[love] = gd.clampf(gd.float(pet.needs[love]) - PetSystem._num(c, 'wish_miss', 0.0), 0.0, 100.0);
    }
    world.emit('pet_wish_expired', { pet: pet.uid, wish: id });
  }

  // The wish entry `pet` holds now ({} for none).
  static wish_of(world, pet) {
    if (gd.is_empty(pet.wish)) {
      return {};
    }
    for (const w of gd.get(PetSystem.kind_of(world.pack, pet), 'wishes', [])) {
      if (gd.str(gd.get(w, 'id', '')) === gd.str(pet.wish['id'])) {
        return w;
      }
    }
    return {};
  }

  static _grant(world, pet) {
    const w = PetSystem.wish_of(world, pet);
    const id = gd.str(gd.get(pet.wish, 'id', ''));
    pet.wish = {};
    pet.wish_last = id;
    const love = PetSystem.role(world.pack, 'love_need');
    if (love !== '' && gd.has(pet.needs, love)) {
      pet.needs[love] = gd.clampf(gd.float(pet.needs[love]) + PetSystem._num(w, 'joy', 0.0), 0.0, 100.0);
    }
    pet.thanks_until = world.now + WishSystem.thanks_seconds(world);
    pet.current = {};
    world.emit('pet_wish_granted', { pet: pet.uid, wish: id });
  }

  static _wish_by_action(world, pet, action_id) {
    const w = PetSystem.wish_of(world, pet);
    if (!gd.is_empty(w) && gd.get(w, 'actions', []).includes(action_id)) {
      PetSystem._grant(world, pet);
    }
  }

  // --- people looking after pets ---

  // The gain `best_target` found for its pick (read right after the call).
  static target_gain = 0.0;

  // For a care action that names `kinds` (any kind when empty) and gives the pet needs `ids`
  // by `gains` (and cures it, with `cures`): of the pets at home nobody else is looking after,
  // the one that lacks most of what it gives (the first on a tie); -1 for none. Sets
  // `target_gain`, scored like a need gain (a cure adds the pack's `cure_gain`).
  static best_target(world, kinds, ids, gains, cures, p) {
    let best = -1;
    let best_gain = -1.0;
    for (const pet of world.pets) {
      if (!pet.home()) {
        continue;
      }
      if (kinds.length > 0 && !kinds.includes(pet.kind)) {
        continue;
      }
      if (cures && !pet.sick) {
        continue;
      }
      if (PetSystem.held(world, pet, p)) {
        continue;
      }
      let g = PetSystem._gain_for(pet, ids, gains);
      if (cures) {
        g += PetSystem._num(PetSystem.cfg(world.pack), 'cure_gain', 50.0);
      }
      if (g > best_gain) {
        best_gain = g;
        best = pet.uid;
      }
    }
    PetSystem.target_gain = Math.max(best_gain, 0.0);
    return best;
  }

  static _gain_for(pet, ids, gains) {
    let g = 0.0;
    for (let k = 0; k < ids.length; k++) {
      const nv = gd.get(pet.needs, ids[k]);
      if (nv !== null) {
        const room = 100.0 - gd.float(nv);
        g += Math.min(gains[k], room) * room / 100.0;
      }
    }
    return g;
  }

  // `best_target` for an action's `pet` field.
  static target_for(world, a, p) {
    const t = gd.get(a, 'pet', {});
    const ids = [];
    const gains = [];
    const needs = gd.get(t, 'needs', {});
    for (const n of Object.keys(needs)) {
      ids.push(gd.str(n));
      gains.push(Math.max(gd.float(needs[n]), 0.0));
    }
    return PetSystem.best_target(world, gd.get(t, 'kinds', []), ids, gains, gd.bool(gd.get(t, 'cures', false)), p);
  }

  // Whether the care action `a` suits this pet (kind, and sickness for a cure).
  static suits(a, pet) {
    const t = gd.get(a, 'pet', {});
    const kinds = gd.get(t, 'kinds', []);
    if (kinds.length > 0 && !kinds.includes(pet.kind)) {
      return false;
    }
    return pet.home() && (!gd.bool(gd.get(t, 'cures', false)) || pet.sick);
  }

  // Person `by` starts looking after the pet: it stops what it was doing.
  static on_tended(world, uid, by) {
    const pet = PetSystem.find(world, uid);
    if (pet !== null) {
      pet.current = {};
      pet.held_by = by;
    }
  }

  // A care action finished: its `pet.needs` go to the pet, a cure cures it, and a wish for
  // that action comes true.
  static cared(world, p, uid, action_id) {
    const pet = PetSystem.find(world, uid);
    if (pet === null || !pet.home()) {
      return;
    }
    const t = gd.get(gd.get(world.pack.actions, action_id, {}), 'pet', {});
    PetSystem._apply(world, pet, t);
    world.emit('pet_cared', { pet: pet.uid, person: p.uid, action: action_id });
    PetSystem._wish_by_action(world, pet, action_id);
  }

  // Adds `t.needs` to the pet and, with `t.cures`, makes it well.
  static _apply(world, pet, t) {
    const needs = gd.get(t, 'needs', {});
    for (const n of Object.keys(needs)) {
      if (gd.has(pet.needs, n)) {
        pet.needs[n] = gd.clampf(gd.float(pet.needs[n]) + gd.float(needs[n]), 0.0, 100.0);
      }
    }
    if (gd.bool(gd.get(t, 'cures', false)) && pet.sick) {
      pet.sick = false;
      world.emit('pet_cured', { pet: pet.uid });
    }
  }

  // Command {type: "use_item", item, pet}: an item with a `pet` field used on a pet at home.
  static use_item(world, cmd) {
    const id = gd.str(gd.get(cmd, 'item', ''));
    if (gd.int(gd.get(world.inventory, id, 0)) < 1) {
      return Commands.fail('no_item');
    }
    const pet = PetSystem.find(world, gd.int(gd.get(cmd, 'pet', -1)));
    if (pet === null || !pet.home()) {
      return Commands.fail('no_pet');
    }
    const t = gd.get(world.pack.items[id], 'pet', {});
    if (!gd.isDict(t) || gd.is_empty(t)) {
      return Commands.fail('not_for_pet');
    }
    const kinds = gd.get(t, 'kinds', []);
    if (kinds.length > 0 && !kinds.includes(pet.kind)) {
      return Commands.fail('wrong_pet');
    }
    world.inventory[id] = gd.int(world.inventory[id]) - 1;
    PetSystem._apply(world, pet, t);
    const w = PetSystem.wish_of(world, pet);
    if (gd.str(gd.get(w, 'item', '')) === id) {
      PetSystem._grant(world, pet);
    }
    return Commands.success();
  }

  // --- what a well-kept pet does for the house ---

  // The factor on how long things lie about before they are carried off: the highest `guard`
  // perk of a content pet (1 without one).
  static guard_factor(world) {
    let f = 1.0;
    for (const pet of world.pets) {
      const g = gd.get(gd.get(PetSystem.kind_of(world.pack, pet), 'perks', {}), 'guard');
      if (typeof g === 'number' && g > f && PetSystem.content(world, pet)) {
        f = g;
      }
    }
    return f;
  }

  // `n` of `stock` were just used up: a content pet with a `save` perk for it gives back its
  // share (the fractions add up across uses, so no randomness is drawn).
  static on_consumed(world, stock, n) {
    let share = 0.0;
    let by = -1;
    for (const pet of world.pets) {
      const s = gd.get(gd.get(PetSystem.kind_of(world.pack, pet), 'perks', {}), 'save', {});
      if (gd.isDict(s) && gd.has(s, stock) && gd.float(s[stock]) > share && PetSystem.content(world, pet)) {
        share = gd.float(s[stock]);
        by = pet.uid;
      }
    }
    if (share <= 0.0) {
      return;
    }
    let acc = gd.float(gd.get(world.pet_saved, stock, 0.0)) + share * n;
    while (acc >= 1.0) {
      acc -= 1.0;
      world.stock[stock] = gd.int(gd.get(world.stock, stock, 0)) + 1;
      world.emit('pet_saved', { pet: by, stock: stock });
    }
    world.pet_saved[stock] = acc;
  }
}
