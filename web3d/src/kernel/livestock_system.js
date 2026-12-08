// 照译 game/kernel/sim/livestock_system.gd
// Animals kept for what they give: a pets.json kind with a `livestock` block. They ride on
// `PetSystem` (the same needs, own actions, wishes, illness, care by people, saves), but:
//
// - They live in a pen (`pen`: a room). One can be had only once its pen is built, and a pen
//   holds at most `pen_max` animals (all kinds that name it together). They do not count
//   towards `pets.max`, never run off, never come as strays, cheer nobody and leave no grief.
// - `weight` ({start: [from, to], gain_per_day, lose_per_day, fed_above, hungry_below, min,
//   max}): while its food need is at least `fed_above` (and it is well) it puts weight on;
//   below `hungry_below` it loses some (not while the player is away).
// - `grows_into` ({kind, age} or {kind, weight}): at that age (its own years) or weight it
//   becomes that kind, keeping its name, needs and weight.
// - `sell` ({per_weight, min_weight} or {price}): what it fetches (command `sell_pet`); the
//   pack's `pets.buyer` ({kinds, chance_per_hour, ttl_hours, factor}) sends someone by now
//   and then who offers `factor` times that for the heaviest of `kinds` that would sell
//   (`world.pet_buyer`, answered with `answer_buyer`).
// - `lays` ({collectible, per_day, fed_above, max_lying}): fed and well, it drops a
//   collectible of that type in its pen now and then (while fewer than `max_lying` of them
//   lie about).
// - `young` ({kind, chance_per_day, hours, count: [from, to], fed_above, min_weight}): fed and
//   well, with room in the pen, it may start carrying young; `hours` later `count` animals of
//   `kind` join the pen (as many as there is room for). Meanwhile a kind with actions marked
//   `brood` does only those (a hen sitting on her eggs).
// - `illness_factor`: it falls ill that many times as often as a pet (`pets.illness_chance_per_day`);
//   `sick_when_hungry`: below `hungry_below`, that many times as often again.
// While the player is away nothing harsh happens: no weight is lost, it does not die of old
// age, no buyer calls. Randomness only through `world.rng`, drawn only where an animal could
// do the thing.
import * as gd from './gd.js';
import { Commands } from './commands.js';
import { EconomySystem } from './economy_system.js';
import { PetSystem } from './pet_system.js';
import { CollectibleSystem } from './collectible_system.js';

export class LivestockSystem {
  // Animals born in this step, added once the step's loop over the pets is done: [[kind, pen]].
  static _pending = [];

  static block(pack, kind) {
    const b = gd.get(gd.get(pack.pets, kind, {}), 'livestock', {});
    return gd.isDict(b) ? b : {};
  }

  static is_livestock(pack, kind) {
    return !gd.is_empty(LivestockSystem.block(pack, kind));
  }

  static of(pack, pet) {
    return LivestockSystem.block(pack, pet.kind);
  }

  static _num(c, key, d) {
    const v = gd.get(c, key, d);
    return (typeof v === 'number') ? v : d;
  }

  // The pen of a livestock kind ("" for none).
  static pen_of(pack, kind) {
    return gd.str(gd.get(LivestockSystem.block(pack, kind), 'pen', ''));
  }

  // How many animals live in `pen` now.
  static in_pen(world, pen) {
    let n = 0;
    for (const p of world.pets) {
      if (p.home() && LivestockSystem.pen_of(world.pack, p.kind) === pen) {
        n += 1;
      }
    }
    return n;
  }

  // "" when an animal of the livestock `kind` may come now, else why not ("no_pen",
  // "pen_full").
  static can_take(world, kind) {
    const b = LivestockSystem.block(world.pack, kind);
    const pen = gd.str(gd.get(b, 'pen', ''));
    if (pen !== '' && !world.rooms_built.includes(pen)) {
      return 'no_pen';
    }
    if (LivestockSystem.in_pen(world, pen) >= Math.trunc(LivestockSystem._num(b, 'pen_max', 1.0))) {
      return 'pen_full';
    }
    return '';
  }

  // A new animal of a livestock kind just came: its starting weight.
  static on_added(world, pet) {
    const wt = gd.get(LivestockSystem.of(world.pack, pet), 'weight', {});
    if (gd.is_empty(wt) || pet.weight > 0.0) {
      return;
    }
    pet.weight = PetSystem._range(world, gd.get(wt, 'start', [10, 10]));
  }

  // The animals the pack gives a new household (`pets.start`: [{kind, count}]), in their pens
  // where those are built.
  static start(world) {
    if (!PetSystem.enabled(world.pack)) {
      return;
    }
    const list = gd.get(PetSystem.cfg(world.pack), 'start', []);
    if (!Array.isArray(list)) {
      return;
    }
    for (const e of list) {
      const kind = gd.str(gd.get(e, 'kind', ''));
      const cnt = gd.int(gd.get(e, 'count', 1));
      for (let i = 0; i < cnt; i++) {
        if (gd.has(world.pack.pets, kind) && PetSystem.can_take(world, kind) === '') {
          PetSystem.add(world, kind, 'start');
        }
      }
    }
  }

  // Once a game minute for an animal at home (`md` seconds): weight, growing up, laying and
  // young. Returns true when it became another kind (the rest of its minute is skipped).
  static minute(world, pet, md) {
    const _num = LivestockSystem._num;
    const b = LivestockSystem.of(world.pack, pet);
    const food = PetSystem.role(world.pack, 'food_need');
    const fed = gd.float(gd.get(pet.needs, food, 100.0));
    const wt = gd.get(b, 'weight', {});
    if (!gd.is_empty(wt)) {
      if (fed >= _num(wt, 'fed_above', 50.0) && !pet.sick) {
        pet.weight = Math.min(pet.weight + _num(wt, 'gain_per_day', 0.0) * md / 86400.0, _num(wt, 'max', 1e9));
      } else if (fed < _num(wt, 'hungry_below', 0.0) && !world.offline) {
        pet.weight = Math.max(pet.weight - _num(wt, 'lose_per_day', 0.0) * md / 86400.0, Math.min(_num(wt, 'min', 0.0), pet.weight));
      }
    }
    const g = gd.get(b, 'grows_into', {});
    if (!gd.is_empty(g) && gd.has(world.pack.pets, gd.str(gd.get(g, 'kind', '')))) {
      if ((gd.has(g, 'age') && pet.age >= _num(g, 'age', 0.0)) || (gd.has(g, 'weight') && pet.weight >= _num(g, 'weight', 0.0))) {
        LivestockSystem.grow(world, pet, gd.str(g['kind']));
        return true;
      }
    }
    const pen = gd.str(gd.get(b, 'pen', ''));
    const lays = gd.get(b, 'lays', {});
    if (!gd.is_empty(lays) && pet.young_at === 0 && !pet.sick && fed >= _num(lays, 'fed_above', 0.0)) {
      const type = gd.str(gd.get(lays, 'collectible', ''));
      if (world.rng.chance(_num(lays, 'per_day', 0.0) * md / 86400.0) && LivestockSystem.lying(world, type) < Math.trunc(_num(lays, 'max_lying', 3.0))) {
        const uid = CollectibleSystem.spawn(world, type, pen);
        if (uid >= 0) {
          world.emit('pet_laid', { pet: pet.uid, collectible: uid, kind: type });
        }
      }
    }
    const y = gd.get(b, 'young', {});
    if (!gd.is_empty(y) && gd.has(world.pack.pets, gd.str(gd.get(y, 'kind', '')))) {
      if (pet.young_at > 0) {
        if (world.now >= pet.young_at) {
          LivestockSystem._bring_young(world, pet, y, pen);
        }
      } else if (!pet.sick && fed >= _num(y, 'fed_above', 0.0) && pet.weight >= _num(y, 'min_weight', 0.0)
          && LivestockSystem.in_pen(world, pen) + LivestockSystem._pending.length < Math.trunc(_num(b, 'pen_max', 1.0))
          && world.rng.chance(_num(y, 'chance_per_day', 0.0) * md / 86400.0)) {
        pet.young_at = world.now + Math.trunc(_num(y, 'hours', 24.0) * 3600.0);
        pet.current = {};  // a kind that broods goes and sits now
        world.emit('pet_expecting', { pet: pet.uid });
      }
    }
    return false;
  }

  // How many collectibles of `type` lie about.
  static lying(world, type) {
    let n = 0;
    for (const c of world.collectibles) {
      if (gd.str(c.type) === type) {
        n += 1;
      }
    }
    return n;
  }

  static _bring_young(world, pet, y, pen) {
    pet.young_at = 0;
    pet.current = {};
    const r = gd.get(y, 'count', [1, 1]);
    let n = world.rng.randi_range(gd.int(r[0]), gd.int(r[1]));
    const room = Math.trunc(LivestockSystem._num(LivestockSystem.block(world.pack, pet.kind), 'pen_max', 1.0)) - LivestockSystem.in_pen(world, pen) - LivestockSystem._pending.length;
    n = gd.clampi(n, 0, Math.max(room, 0));
    for (let i = 0; i < n; i++) {
      LivestockSystem._pending.push(gd.str(y['kind']));
    }
    world.emit('pet_young', { pet: pet.uid, kind: gd.str(y['kind']), count: n });
  }

  // Adds the animals born during this step's loop (called by `PetSystem.step` after it).
  static flush(world) {
    if (LivestockSystem._pending.length === 0) {
      return;
    }
    const list = LivestockSystem._pending.slice();
    LivestockSystem._pending.length = 0;
    for (const kind of list) {
      PetSystem.add(world, gd.str(kind), 'born', '', 0.0);
    }
  }

  // It becomes `kind` (a chick a hen, a piglet a pig): name, needs and weight stay.
  static grow(world, pet, kind) {
    const from = pet.kind;
    pet.kind = kind;
    pet.current = {};
    pet.last_action = '';
    pet.done_at = {};
    pet.wish = {};
    pet.wish_last = '';
    LivestockSystem.on_added(world, pet);
    world.emit('pet_grew', { pet: pet.uid, from: from, kind: kind });
  }

  // What it fetches now (0 when it would not sell: not at home, no `sell`, too light).
  static price(world, pet) {
    if (pet === null || pet === undefined || !pet.home()) {
      return 0;
    }
    const s = gd.get(LivestockSystem.of(world.pack, pet), 'sell', {});
    if (gd.is_empty(s) || pet.weight < LivestockSystem._num(s, 'min_weight', 0.0)) {
      return 0;
    }
    if (gd.has(s, 'per_weight')) {
      return Math.max(gd.roundi(pet.weight * LivestockSystem._num(s, 'per_weight', 0.0)), 0);
    }
    return Math.max(Math.trunc(LivestockSystem._num(s, 'price', 0.0)), 0);
  }

  // Command {type: "sell_pet", pet}: sells an animal at home for its `price`.
  static sell(world, cmd) {
    const pet = PetSystem.find(world, gd.int(gd.get(cmd, 'pet', -1)));
    if (pet === null || !pet.home()) {
      return Commands.fail('no_pet');
    }
    const p = LivestockSystem.price(world, pet);
    if (p <= 0) {
      return Commands.fail('not_for_sale');
    }
    LivestockSystem._sold(world, pet, p, 'market');
    return Commands.success({ price: p });
  }

  static _sold(world, pet, money, to) {
    pet.alive = false;
    pet.cause = 'sold';
    pet.died_at = world.now;
    pet.current = {};
    pet.wish = {};
    pet.young_at = 0;
    if (gd.int(gd.get(world.pet_buyer, 'pet', -1)) === pet.uid) {
      world.pet_buyer = {};
    }
    EconomySystem.earn(world, money, 'livestock');
    world.emit('pet_sold', { pet: pet.uid, price: money, to: to });
  }

  // Once a game hour: an offer that ran out (or whose animal is gone) is withdrawn; with none
  // waiting, while the player is here, a buyer may come for the heaviest animal that would
  // sell.
  static buyer_step(world, c) {
    const _num = LivestockSystem._num;
    const b = gd.get(c, 'buyer', {});
    if (!gd.isDict(b) || gd.is_empty(b)) {
      return;
    }
    if (!gd.is_empty(world.pet_buyer)) {
      const had = PetSystem.find(world, gd.int(gd.get(world.pet_buyer, 'pet', -1)));
      if (world.now >= gd.int(gd.get(world.pet_buyer, 'expires_at', 0)) || had === null || !had.home()) {
        const uid = gd.int(gd.get(world.pet_buyer, 'pet', -1));
        world.pet_buyer = {};
        world.emit('buyer_left', { pet: uid });
      }
      return;
    }
    if (world.offline) {
      return;
    }
    const kinds = gd.get(b, 'kinds', []);
    let best = null;
    for (const pet of world.pets) {
      if ((kinds.length === 0 || kinds.includes(pet.kind)) && LivestockSystem.price(world, pet) > 0
          && (best === null || pet.weight > best.weight)) {
        best = pet;
      }
    }
    if (best === null || !world.rng.chance(_num(b, 'chance_per_hour', 0.0))) {
      return;
    }
    world.pet_buyer = {
      pet: best.uid, price: gd.roundi(LivestockSystem.price(world, best) * _num(b, 'factor', 1.0)),
      expires_at: world.now + Math.trunc(_num(b, 'ttl_hours', 4.0) * 3600.0),
    };
    world.emit('buyer_arrived', { pet: best.uid, price: gd.int(world.pet_buyer['price']) });
  }

  // Command {type: "answer_buyer", accept}: sell to the buyer at the gate, or send them off.
  static answer_buyer(world, cmd) {
    if (gd.is_empty(world.pet_buyer)) {
      return Commands.fail('no_buyer');
    }
    const offer = world.pet_buyer;
    const pet = PetSystem.find(world, gd.int(gd.get(offer, 'pet', -1)));
    if (!gd.bool(gd.get(cmd, 'accept', false)) || pet === null || !pet.home()) {
      world.pet_buyer = {};
      world.emit('buyer_left', { pet: gd.int(gd.get(offer, 'pet', -1)) });
      return gd.bool(gd.get(cmd, 'accept', false)) === false ? Commands.success() : Commands.fail('no_pet');
    }
    LivestockSystem._sold(world, pet, gd.int(offer['price']), 'buyer');
    return Commands.success({ price: gd.int(offer['price']) });
  }
}
