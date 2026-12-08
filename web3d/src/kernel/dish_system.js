// 照 game/kernel/sim/dish_system.gd 逐行翻。
// Cooked food as a thing in the house (only with a dishes.json). An action that `serves` a
// dish puts it on the first object of the dish's `on` types (in that order); actions that
// `eats` it send people over to take a portion each. When the last portion is gone (or the
// dish was left out for `ttl_hours`), what is left becomes a mess of its `leaves` type on
// that spot, and a dish with `scraps` adds one to that stock (the leftovers). A dish is
// "claimed" by everyone currently going for it; it has room for as many
// eaters as it has portions left.
//
// world.dishes: {uid, type, object_uid, room, x, y, portions, expires_at (0: never)}.
import * as gd from './gd.js';
import { MessSystem } from './mess_system.js';

export class DishSystem {
  static enabled(pack) {
    return !gd.is_empty(pack.dishes);
  }

  // Dishes left out too long go to waste.
  static step(world, _dt) {
    if (gd.is_empty(world.dishes)) {
      return;
    }
    let i = 0;
    while (i < world.dishes.length) {
      const d = world.dishes[i];
      if (gd.int(d.expires_at) > 0 && world.now >= gd.int(d.expires_at)) {
        DishSystem._clear(world, i, 'wasted');
      } else {
        i += 1;
      }
    }
  }

  // How many dishes of `type` are out now.
  static count(world, type) {
    let n = 0;
    for (const d of world.dishes) {
      if (d.type === type) {
        n += 1;
      }
    }
    return n;
  }

  // True when another dish of `type` may be served (fewer than its `max_out` are out).
  static may_serve(world, type) {
    const dt = gd.get(world.pack.dishes, type, {});
    return !gd.is_empty(dt) && DishSystem.count(world, type) < gd.int(gd.get(dt, 'max_out', 1));
  }

  // Puts a fresh dish of `type` on the first object of its `on` types (in that order: the
  // table before the stove). Returns its uid, or -1 when the type is unknown or the house has
  // none of those objects.
  static serve(world, type) {
    const dt = gd.get(world.pack.dishes, type, {});
    if (gd.is_empty(dt)) {
      return -1;
    }
    let spot = {};
    for (const t of dt['on']) {
      for (const o of world.objects) {
        if (o.type === t) {
          spot = o;
          break;
        }
      }
      if (!gd.is_empty(spot)) {
        break;
      }
    }
    if (gd.is_empty(spot)) {
      return -1;
    }
    const uid = world.next_uid();
    const ttl = gd.float(gd.get(dt, 'ttl_hours', 0));
    world.dishes.push({
      uid: uid, type: type, object_uid: gd.int(spot.uid), room: gd.str(spot.room),
      x: gd.int(spot.x), y: gd.int(spot.y), portions: gd.int(dt['portions']),
      expires_at: ttl > 0.0 ? world.now + Math.trunc(ttl * 3600.0) : 0,
    });
    world.emit('dish_served', { uid: uid, kind: type, object: gd.int(spot.uid) });
    return uid;
  }

  // The dish with this uid, or {} when missing.
  static find(world, uid) {
    for (const d of world.dishes) {
      if (d.uid === uid) {
        return d;
      }
    }
    return {};
  }

  // First dish of one of `types` (stable order) with a portion nobody but `p` is going for.
  static first_free(world, types, p) {
    for (const d of world.dishes) {
      if (!gd.has(types, d.type)) {
        continue;
      }
      let others = 0;
      for (const q of world.people) {
        if (q !== p && q.alive && !gd.is_empty(q.current) && gd.int(gd.get(q.current, 'target_uid', -1)) === gd.int(d.uid)) {
          others += 1;
        }
      }
      if (others < gd.int(d.portions)) {
        return d.uid;
      }
    }
    return -1;
  }

  // Takes one portion; the last one leaves the empty bowls behind. Unknown uids are ignored.
  static eat(world, uid) {
    for (let i = 0; i < world.dishes.length; i++) {
      const d = world.dishes[i];
      if (gd.int(d.uid) !== uid) {
        continue;
      }
      d.portions = gd.int(d.portions) - 1;
      if (gd.int(d.portions) <= 0) {
        DishSystem._clear(world, i, 'eaten');
      }
      return;
    }
  }

  static _clear(world, i, how) {
    const d = world.dishes[i];
    world.dishes.splice(i, 1);
    world.emit('dish_finished', { uid: gd.int(d.uid), kind: gd.str(d.type), how: how });
    const scraps = gd.str(gd.get(gd.get(world.pack.dishes, d.type, {}), 'scraps', ''));
    if (scraps !== '') {
      world.stock[scraps] = gd.int(gd.get(world.stock, scraps, 0)) + 1;
    }
    const leaves = gd.str(gd.get(gd.get(world.pack.dishes, d.type, {}), 'leaves', ''));
    if (leaves !== '' && world.rooms_built.includes(gd.str(d.room))) {
      // Vector2i(x, y) → { x, y }
      MessSystem.spawn(world, leaves, gd.str(d.room), { x: gd.int(d.x), y: gd.int(d.y) });
    }
  }
}
