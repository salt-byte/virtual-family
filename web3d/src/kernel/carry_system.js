// 照译 game/kernel/sim/carry_system.gd
// Carrying what was picked up or swept to where it belongs. A collectible type or a mess
// type with `stow` (an object type) is not settled where it lay: when the picking or
// cleaning action is done, the one who did it carries it to the nearest object of that
// type in a built room (the second leg of the same action: `Person.current` keeps the
// action id and gets `carry`), and only when they put it down does it count: a
// collectible goes into the box (or, with `stock`, into that stock), litter pays its
// `scrap`. A pack (or a house) without such an object settles at once, as before.
// Called away on the way (`drop`), they let it fall where they are: a collectible lies
// there again, a mess spills there again.
//
// The leg's length is a pure function of the plan: the cells between where the thing lay
// and the object, walked at `carry.cell_s` seconds a cell, plus `carry.drop_s` to put it
// down, in whole steps. The view walks the same way at its own pace (see `PersonView`).
//
// `Person.current.carry`: {kind ("collectible" / "mess"), type, uid (what it was), room, x,
// y (where it lay), total_s (the leg's length), plus `c` (the collectible itself) for a
// collectible}. Events: carry_started {person, kind, type, to (object uid)}, carried
// {person, kind, type, to}, carry_dropped {person, kind, type, room, x, y}.
//
// Vector2i 在 JS 里用 {x, y} 普通对象表示。
import * as gd from './gd.js';
import { CollectibleSystem } from './collectible_system.js';
import { MessSystem } from './mess_system.js';

export class CarrySystem {
  // The object type `kind` ("collectible" / "mess") of `type` is carried to ("" for none).
  static stow_type(pack, kind, type) {
    const table = kind === 'collectible' ? pack.collectibles : pack.mess_types;
    return gd.str(gd.get(gd.get(table, type, {}), 'stow', ''));
  }

  // The site cell of a spot (room-local cell x, y of a room with a plan position).
  static site_cell(pack, room, x, y) {
    const r = gd.get(pack.rooms, room, {});
    return { x: gd.int(gd.get(r, 'x', 0)) + x, y: gd.int(gd.get(r, 'y', 0)) + y };
  }

  // The uid of the nearest object of `type` in a built room to the spot (-1 for none).
  static destination(world, type, room, x, y) {
    const from = CarrySystem.site_cell(world.pack, room, x, y);
    let best = -1;
    let best_d = Infinity;
    for (const o of world.objects) {
      if (gd.str(o.type) !== type || !world.rooms_built.includes(gd.str(o.room))) {
        continue;
      }
      const d = CarrySystem._cells(from, CarrySystem.site_cell(world.pack, gd.str(o.room), gd.int(o.x), gd.int(o.y)));
      if (d < best_d) {
        best_d = d;
        best = gd.int(o.uid);
      }
    }
    return best;
  }

  static _cells(a, b) {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  }

  // Seconds of the leg from the spot to object `uid`: walk plus putting it down, whole steps.
  static leg_s(world, room, x, y, uid) {
    const o = world.object(uid);
    const c = world.pack.cfg('carry');
    const cells = CarrySystem._cells(CarrySystem.site_cell(world.pack, room, x, y), CarrySystem.site_cell(world.pack, gd.str(o.room), gd.int(o.x), gd.int(o.y)));
    const s = cells * gd.float(gd.get(c, 'cell_s', 0.5)) + gd.float(gd.get(c, 'drop_s', 3.0));
    return Math.max(Math.ceil(s / world.step_s), 1) * world.step_s;
  }

  // When the action `p` just finished picked up collectible `c` (already off the ground) or
  // cleaned mess `m`: starts the carry leg and returns true, or returns false (nowhere to
  // take it; the caller settles at once).
  static begin(world, p, action_id, kind, thing, led = false) {
    if (!p.alive) {
      return false;
    }
    const type = gd.str(gd.get(thing, 'type', ''));
    const stow = CarrySystem.stow_type(world.pack, kind, type);
    if (stow === '') {
      return false;
    }
    const room = gd.str(gd.get(thing, 'room', ''));
    const to = CarrySystem.destination(world, stow, room, gd.int(gd.get(thing, 'x', 0)), gd.int(gd.get(thing, 'y', 0)));
    if (to < 0) {
      return false;
    }
    const total = CarrySystem.leg_s(world, room, gd.int(gd.get(thing, 'x', 0)), gd.int(gd.get(thing, 'y', 0)), to);
    const carry = {
      kind: kind, type: type, uid: gd.int(gd.get(thing, 'uid', -1)), room: room,
      x: gd.int(gd.get(thing, 'x', 0)), y: gd.int(gd.get(thing, 'y', 0)), total_s: total,
    };
    if (kind === 'collectible') {
      carry['c'] = gd.duplicate(thing, true);
    }
    p.current = { action: action_id, object_uid: to, target_uid: -1, remaining_s: total, carry: carry };
    if (led) {
      p.current['led'] = true;
    }
    world.emit('carry_started', { person: p.uid, kind: kind, type: type, to: to });
    return true;
  }

  // One step of a carry leg: counts down, and settles when it is done.
  static progress(world, p, dt) {
    const cur = p.current;
    cur['remaining_s'] = gd.int(cur['remaining_s']) - Math.trunc(dt);
    if (gd.int(cur['remaining_s']) > 0) {
      return;
    }
    const carry = cur['carry'];
    const to = gd.int(gd.get(cur, 'object_uid', -1));
    p.current = {};
    CarrySystem._settle(world, p, carry);
    world.emit('carried', { person: p.uid, kind: gd.str(carry.kind), type: gd.str(carry.type), to: to });
  }

  static _settle(world, p, carry) {
    if (gd.str(carry.kind) === 'collectible') {
      CollectibleSystem.settle(world, p, gd.get(carry, 'c', {}));
    } else {
      MessSystem.scrap(world, gd.str(carry.type), p.uid);
    }
  }

  // Called away while carrying: the thing falls where they are now (along the way from where
  // it lay to the object, by the share of the leg walked), in a built room; else where it
  // lay. A collectible lies there again (with the time it had left), a mess spills again.
  static drop(world, p) {
    const cur = p.current;
    const carry = gd.get(cur, 'carry', {});
    if (gd.is_empty(carry)) {
      return;
    }
    const spot = CarrySystem._spot_on_the_way(world, carry, gd.int(gd.get(cur, 'object_uid', -1)), gd.int(gd.get(cur, 'remaining_s', 0)));
    const kind = gd.str(carry.kind);
    if (kind === 'collectible') {
      const c = gd.duplicate(gd.get(carry, 'c', {}), true);
      if (!gd.is_empty(c)) {
        c['room'] = spot[0];
        c['x'] = spot[1];
        c['y'] = spot[2];
        world.collectibles.push(c);
      }
    } else {
      MessSystem.spawn(world, gd.str(carry.type), spot[0], { x: spot[1], y: spot[2] });
    }
    world.emit('carry_dropped', {
      person: p.uid, kind: kind, type: gd.str(carry.type),
      room: spot[0], x: spot[1], y: spot[2],
    });
  }

  // [room, x, y]: the built-room cell nearest the point the share walked of the leg reaches.
  static _spot_on_the_way(world, carry, to, remaining) {
    const room = gd.str(carry.room);
    const here = [room, gd.int(carry.x), gd.int(carry.y)];
    const o = world.object(to);
    if (gd.is_empty(o)) {
      return here;
    }
    const drop_s = gd.float(gd.get(world.pack.cfg('carry'), 'drop_s', 3.0));
    const walk = Math.max(gd.float(carry.total_s) - drop_s, 1.0);
    const share = gd.clampf((gd.float(carry.total_s) - remaining) / walk, 0.0, 1.0);
    const a = CarrySystem.site_cell(world.pack, room, gd.int(carry.x), gd.int(carry.y));
    const b = CarrySystem.site_cell(world.pack, gd.str(o.room), gd.int(o.x), gd.int(o.y));
    const at = { x: gd.roundi(gd.lerpf(a.x, b.x, share)), y: gd.roundi(gd.lerpf(a.y, b.y, share)) };
    let best = here;
    let best_d = Infinity;
    for (const rid of world.rooms_built) {
      const r = world.pack.rooms[rid];
      const lx = gd.clampi(at.x - gd.int(r.x), 0, gd.int(r.w) - 1);
      const ly = gd.clampi(at.y - gd.int(r.y), 0, gd.int(r.h) - 1);
      const d = CarrySystem._cells(at, { x: gd.int(r.x) + lx, y: gd.int(r.y) + ly });
      if (d < best_d) {
        best_d = d;
        best = [gd.str(rid), lx, ly];
      }
    }
    return best;
  }
}
