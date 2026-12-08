// 照译 game/kernel/sim/collectible_system.gd
// Things that drop outdoors: random spawns, expiry, and pick-up settlement.
// A collectible is "claimed" while a living person's picking action targets it.
// With `collect_keep` (pack.json) every find goes into the box (`World.box`, kind -> count)
// and the player sells the extras with the command `sell_collectible`, keeping one of each;
// a collectible with `keepsake` never sells (and with weight 0 never drops: a story gives it).
import * as gd from './gd.js';
import { Commands } from './commands.js';
import { EconomySystem } from './economy_system.js';
import { AutonomySystem } from './autonomy_system.js';
import { ServiceSystem } from './service_system.js';
import { PetSystem } from './pet_system.js';
import { StorySystem } from './story_system.js';

export class CollectibleSystem {
  // Expires old drops, then maybe spawns one while below the cap.
  static step(world, dt) {
    CollectibleSystem._expire(world);
    // One drop per `collectible_interval_min` on average, per minute scaled to the step.
    if (CollectibleSystem._ordinary_count(world) < gd.int(world.pack.cfg('collectible_max'))
        && world.rng.chance(1.0 / gd.float(world.pack.cfg('collectible_interval_min')) * (dt / 60.0) * ServiceSystem.drop_factor(world))) {
      CollectibleSystem.spawn(world);
    }
  }

  // Ordinary collectibles on the ground (story fragments do not count toward the cap).
  static _ordinary_count(world) {
    let n = 0;
    for (const c of world.collectibles) {
      if (!gd.has(c, 'story')) {
        n += 1;
      }
    }
    return n;
  }

  // Adds one collectible of `type` ("" picks by weight) in a random built outdoor room (one of
  // the type's `rooms` when any of those is built and outdoor) and returns its uid; -1 when
  // the type is unknown or there is no outdoor room. `in_room` (built) puts it there instead
  // (an egg laid in the pen).
  static spawn(world, type = '', in_room = '') {
    let rooms = world.rooms_built.filter(r => gd.bool(world.pack.rooms[r]['outdoor']));
    if (rooms.length === 0 || gd.is_empty(world.pack.collectibles)) {
      return -1;
    }
    if (type === '') {
      const ids = Object.keys(world.pack.collectibles);
      const weights = ids.map(id => gd.float(world.pack.collectibles[id]['weight']));
      type = gd.str(world.rng.weighted_pick(ids, weights));
    } else if (!gd.has(world.pack.collectibles, type)) {
      return -1;
    }
    const preferred = gd.get(world.pack.collectibles[type], 'rooms', []);
    if (preferred.length > 0) {
      const there = rooms.filter(r => preferred.includes(r));
      if (there.length > 0) {
        rooms = there;
      }
    }
    const room = (in_room !== '' && world.rooms_built.includes(in_room)) ? in_room : gd.str(world.rng.pick(rooms));
    const r = world.pack.rooms[room];
    const uid = world.next_uid();
    // 字典字面量里的值按书写顺序求值：先 x 再 y
    const cx = world.rng.randi_range(0, gd.int(r['w']) - 1);
    const cy = world.rng.randi_range(0, gd.int(r['h']) - 1);
    world.collectibles.push({
      uid: uid, type: type, room: room,
      x: cx, y: cy,
      expires_at: world.now + CollectibleSystem._ttl_s(world),
    });
    world.emit('collectible_spawned', { uid: uid, kind: type, room: room });
    return uid;
  }

  // How long a new drop lies about: `collectible_ttl_min`, longer while a well-kept pet
  // guards the house (see `PetSystem.guard_factor`).
  static _ttl_s(world) {
    let s = gd.int(world.pack.cfg('collectible_ttl_min')) * 60;
    if (world.pets.length > 0) {
      s = Math.trunc(s * PetSystem.guard_factor(world));
    }
    return s;
  }

  // The collectible with this uid, or {} when missing.
  static find(world, uid) {
    for (const c of world.collectibles) {
      if (c.uid === uid) {
        return c;
      }
    }
    return {};
  }

  // True when a living person other than `except` is on their way to / picking this up.
  static claimed_by_other(world, uid, except) {
    return AutonomySystem.target_claimed(world, uid, 'collectible', except);
  }

  // First collectible (stable order) that nobody but `p` has claimed, else -1.
  static first_free(world, p) {
    for (const c of world.collectibles) {
      if (!CollectibleSystem.claimed_by_other(world, c.uid, p)) {
        return c.uid;
      }
    }
    return -1;
  }

  // Settles a finished pick-up. Kept (`keeps`): it goes into the box. Otherwise the first of
  // each type goes into the collection for free and duplicates pay their value. A collectible
  // that has already gone is ignored.
  static collect(world, p, uid) {
    const c = CollectibleSystem.find(world, uid);
    if (gd.is_empty(c)) {
      return;
    }
    gd.erase(world.collectibles, c);
    CollectibleSystem.settle(world, p, c);
  }

  // Settles collectible `c`, already off the ground (picked up, or carried to where it is
  // kept: see `CarrySystem`). With `stock` (a stock id) it goes into the larder instead of
  // the box.
  static settle(world, p, c) {
    if (gd.is_empty(c)) {
      return;
    }
    const uid = gd.int(gd.get(c, 'uid', -1));
    if (gd.has(c, 'story')) {
      StorySystem.found(world, p, c);
      return;
    }
    const type = gd.str(c['type']);
    if (!gd.has(world.pack.collectibles, type)) {
      return;
    }
    let value = gd.int(world.pack.collectibles[type]['value']);
    const first = gd.int(gd.get(world.collection, type, 0)) === 0;
    world.stats['collected'] = gd.int(world.stats['collected']) + 1;
    world.collection[type] = gd.int(gd.get(world.collection, type, 0)) + 1;
    const stock = gd.str(gd.get(world.pack.collectibles[type], 'stock', ''));
    if (stock !== '') {
      world.stock[stock] = gd.int(gd.get(world.stock, stock, 0)) + 1;
      world.emit('collected', { uid: uid, kind: type, value: 0, first: first, person: p.uid, stocked: stock });
      return;
    }
    if (CollectibleSystem.keeps(world.pack)) {
      world.box[type] = gd.int(gd.get(world.box, type, 0)) + 1;
      world.emit('collected', { uid: uid, kind: type, value: 0, first: first, person: p.uid, kept: true });
      return;
    }
    if (first) {
      value = 0;
    } else {
      EconomySystem.earn(world, value, 'collect', p.uid);
    }
    world.emit('collected', { uid: uid, kind: type, value: value, first: first, person: p.uid });
  }

  // True when the pack keeps what is picked up (`collect_keep`).
  static keeps(pack) {
    return gd.bool(pack.cfg('collect_keep'));
  }

  // How many of `kind` in the box could be sold: all but one (none of a keepsake).
  static extras(world, kind) {
    if (gd.bool(gd.get(gd.get(world.pack.collectibles, kind, {}), 'keepsake', true))) {
      return 0;
    }
    return Math.max(0, gd.int(gd.get(world.box, kind, 0)) - 1);
  }

  // What all the extras in the box would fetch now.
  static extras_value(world) {
    let total = 0;
    for (const kind of Object.keys(world.box)) {
      total += CollectibleSystem.extras(world, gd.str(kind)) * gd.int(gd.get(gd.get(world.pack.collectibles, kind, {}), 'value', 0));
    }
    return total;
  }

  // Player command {kind, all}: sells extras from the box at their `value`, always keeping one
  // of each. With `kind`: one of that kind, or every extra of it with `all`; without
  // `kind`, every extra in the box.
  static sell(world, cmd) {
    if (!CollectibleSystem.keeps(world.pack)) {
      return Commands.fail('no_box');
    }
    let kinds = Object.keys(world.box);
    let all = true;
    if (gd.has(cmd, 'kind')) {
      const kind = gd.str(cmd['kind']);
      if (!gd.has(world.pack.collectibles, kind)) {
        return Commands.fail('no_such_thing');
      }
      if (gd.bool(world.pack.collectibles[kind]['keepsake'])) {
        return Commands.fail('keepsake');
      }
      kinds = [kind];
      all = gd.bool(gd.get(cmd, 'all', false));
    }
    let count = 0;
    let amount = 0;
    for (const kind of kinds) {
      let n = CollectibleSystem.extras(world, gd.str(kind));
      if (!all) {
        n = Math.min(n, 1);
      }
      if (n <= 0) {
        continue;
      }
      world.box[kind] = gd.int(world.box[kind]) - n;
      count += n;
      amount += n * gd.int(world.pack.collectibles[kind]['value']);
    }
    if (count === 0) {
      return Commands.fail('nothing_to_sell');
    }
    EconomySystem.earn(world, amount, 'collect');
    world.emit('collectibles_sold', { kind: gd.str(gd.get(cmd, 'kind', '')), count: count, amount: amount });
    return Commands.success({ count: count, amount: amount });
  }

  static _expire(world) {
    for (const c of world.collectibles.slice()) {
      if (world.now < gd.int(c['expires_at'])) {
        continue;
      }
      gd.erase(world.collectibles, c);
      for (const q of world.people) {
        if (q.alive && !gd.is_empty(q.current) && gd.int(gd.get(q.current, 'target_uid', -1)) === c.uid
            && AutonomySystem.target_kind(world.pack.actions[q.current['action']]) === 'collectible') {
          AutonomySystem.cancel(world, q);
        }
      }
      world.emit('collectible_expired', { uid: c.uid });
    }
  }
}
