// 照译 game/kernel/sim/house_system.gd
// Rooms and furniture: where an object may stand, and the commands that build and arrange the house.
import * as gd from './gd.js';
import { Commands } from './commands.js';
import { EconomySystem } from './economy_system.js';
import { AutonomySystem } from './autonomy_system.js';

export class HouseSystem {
  // "" when `type` fits at (x, y) in `room`; otherwise why not. `ignore_uid` skips one object
  // (the one being moved) in the overlap test.
  static can_place(world, type, room, x, y, ignore_uid = -1) {
    const t = gd.get(world.pack.object_types, type, {});
    if (gd.is_empty(t)) {
      return 'no_object_type';
    }
    const r = gd.get(world.pack.rooms, room, {});
    if (gd.is_empty(r)) {
      return 'no_room';
    }
    if (!world.rooms_built.includes(room)) {
      return 'room_not_built';
    }
    if (gd.bool(r['outside'])) {
      return 'wrong_area';  // a place beyond the house: nothing is set down there
    }
    if (gd.bool(t['outdoor']) !== gd.bool(r['outdoor'])) {
      return 'wrong_area';
    }
    const w = gd.int(t['w']);
    const h = gd.int(t['h']);
    if (x < 0 || y < 0 || x + w > gd.int(r['w']) || y + h > gd.int(r['h'])) {
      return 'out_of_bounds';
    }
    for (const o of world.objects) {
      if (gd.int(o['uid']) === ignore_uid || gd.str(o['room']) !== room) {
        continue;
      }
      const ot = world.pack.object_types[o['type']];
      if (x < gd.int(o['x']) + gd.int(ot['w']) && gd.int(o['x']) < x + w
          && y < gd.int(o['y']) + gd.int(ot['h']) && gd.int(o['y']) < y + h) {
        return 'overlap';
      }
    }
    return '';
  }

  // Whether `type` is fixed furniture (part of the house: never bought, moved or sold).
  static is_fixed(world, type) {
    return gd.bool(gd.get(gd.get(world.pack.object_types, type, {}), 'fixed', false));
  }

  // Adds the room's `props` (its fixed furniture) for free; a spot that is taken is skipped.
  // `missing_only`: only props whose kind has no object in the room yet (old saves).
  static place_props(world, room, missing_only = false) {
    for (const pr of gd.get(gd.get(world.pack.rooms, room, {}), 'props', [])) {
      const type = gd.str(pr['type']);
      if (missing_only && world.objects.some(o => o['type'] === type && o['room'] === room)) {
        continue;
      }
      world.add_object(type, room, gd.int(pr['x']), gd.int(pr['y']));
    }
  }

  static place(world, cmd) {
    const type = gd.str(gd.get(cmd, 'object_type', ''));
    if (HouseSystem.is_fixed(world, type)) {
      return Commands.fail('fixed');
    }
    const why = HouseSystem.can_place(world, type, gd.str(gd.get(cmd, 'room', '')), gd.int(gd.get(cmd, 'x', 0)), gd.int(gd.get(cmd, 'y', 0)));
    if (why !== '') {
      return Commands.fail(why);
    }
    if (!EconomySystem.spend(world, gd.int(world.pack.object_types[type]['price']))) {
      return Commands.fail('no_money');
    }
    const uid = world.add_object(type, gd.str(cmd['room']), gd.int(cmd['x']), gd.int(cmd['y']));
    return Commands.success({ uid: uid });
  }

  static move(world, cmd) {
    const uid = gd.int(gd.get(cmd, 'object', -1));
    const o = world.object(uid);
    if (gd.is_empty(o)) {
      return Commands.fail('no_object');
    }
    if (HouseSystem.is_fixed(world, gd.str(o['type']))) {
      return Commands.fail('fixed');
    }
    const room = gd.str(gd.get(cmd, 'room', ''));
    const x = gd.int(gd.get(cmd, 'x', 0));
    const y = gd.int(gd.get(cmd, 'y', 0));
    const why = HouseSystem.can_place(world, gd.str(o['type']), room, x, y, uid);
    if (why !== '') {
      return Commands.fail(why);
    }
    HouseSystem._release_users(world, uid);
    o['room'] = room;
    o['x'] = x;
    o['y'] = y;
    return Commands.success();
  }

  static sell(world, cmd) {
    const uid = gd.int(gd.get(cmd, 'object', -1));
    const o = world.object(uid);
    if (gd.is_empty(o)) {
      return Commands.fail('no_object');
    }
    if (HouseSystem.is_fixed(world, gd.str(o['type']))) {
      return Commands.fail('fixed');
    }
    if (gd.bool(gd.get(world.pack.object_types[o['type']], 'keepsake', false))) {
      return Commands.fail('keepsake');
    }
    HouseSystem._release_users(world, uid);
    const price = gd.int(world.pack.object_types[o['type']]['price']);
    gd.erase(world.objects, o);
    EconomySystem.earn(world, Math.trunc(price * gd.float(world.pack.cfg('sell_back_ratio'))), 'sell');
    return Commands.success();
  }

  static build_room(world, cmd) {
    const id = gd.str(gd.get(cmd, 'room', ''));
    if (!gd.has(world.pack.rooms, id)) {
      return Commands.fail('no_room');
    }
    if (world.rooms_built.includes(id)) {
      return Commands.fail('already_built');
    }
    if (!EconomySystem.spend(world, gd.int(world.pack.rooms[id]['build_cost']))) {
      return Commands.fail('no_money');
    }
    world.rooms_built.push(id);
    HouseSystem.place_props(world, id);
    return Commands.success();
  }

  static _release_users(world, object_uid) {
    for (const p of world.people) {
      if (p.alive && !gd.is_empty(p.current) && gd.int(gd.get(p.current, 'object_uid', -1)) === object_uid) {
        AutonomySystem.cancel(world, p);
      }
    }
  }
}
