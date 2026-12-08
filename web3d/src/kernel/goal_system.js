// 照 game/kernel/sim/goal_system.gd 逐行翻。
// One-off rewards: every step, each goal not yet done is checked in pack order.
import * as gd from './gd.js';
import { EconomySystem } from './economy_system.js';

export class GoalSystem {
  static _NEVER = 0;
  static _MESS_CLEARED = 1;
  static _CURED = 2;
  static _MARRIED = 3;
  static _MONEY = 4;
  static _ROOM = 5;
  static _COLLECTED = 6;
  static _OTHER = 7;  // worked out by `is_met` itself

  static step(world, _dt) {
    if (world.phase !== 'living') {
      return;
    }
    const t = GoalSystem._table(world.pack);
    const ids = t[0];
    const types = t[1];  // PackedInt32Array → 普通数组
    const args = t[2];
    // The goals not done yet, by position in the table, kept on the world while `goals_done`
    // is the same array with the same size (goals are only ever added to it).
    const done = world.goals_done;
    let c = world._goals_open;
    if (gd.is_empty(c) || c[0] !== done || c[1] !== done.length || c[2] !== t) {
      const open = [];
      for (let k = 0; k < ids.length; k++) {
        if (!done.includes(ids[k])) {
          open.push(k);
        }
      }
      c = [done, done.length, t, open];
      world._goals_open = c;
    }
    for (const k of c[3]) {
      // `is_met`, read from the table
      const type = types[k];
      let met = false;
      if (type === GoalSystem._MONEY) {
        met = world.money >= args[k];
      } else if (type === GoalSystem._ROOM) {
        met = world.rooms_built.includes(args[k]);
      } else if (type === GoalSystem._COLLECTED) {
        met = gd.int(world.stats['collected']) >= args[k];
      } else if (type === GoalSystem._CURED) {
        met = gd.int(world.stats['cured']) >= 1;
      } else if (type === GoalSystem._MESS_CLEARED) {
        met = gd.int(world.stats['all_clean']) >= 1;
      } else if (type === GoalSystem._MARRIED) {
        met = world.married;
      } else if (type === GoalSystem._OTHER) {
        met = GoalSystem.is_met(world, world.pack.goals[ids[k]]);
      }
      if (!met) {
        continue;
      }
      const id = ids[k];
      const g = world.pack.goals[id];
      const reward = gd.int(g['reward']);
      EconomySystem.earn(world, reward, 'goal');
      world.goals_done.push(gd.str(id));
      world.emit('goal_done', { goal: id, reward: reward });
    }
  }

  // The pack's goals for `step`: [ids in pack order, `_*` type of each, its amount / room /
  // count], built once per pack (a pack's goals do not change once worlds use it; rebuilt if
  // goals are added or the dictionary is replaced).
  static _table(pack) {
    const t = pack.goal_table;
    if (!gd.is_empty(t) && t[3] === pack.goals && t[0].length === gd.size(pack.goals)) {
      return t;
    }
    const ids = [];
    const types = [];
    const args = [];
    for (const id of Object.keys(pack.goals)) {
      ids.push(id);
      const w = gd.get(pack.goals[id], 'when');
      let type = GoalSystem._NEVER;
      let arg = null;
      if (gd.isDict(w)) {
        switch (gd.str(gd.get(w, 'type', ''))) {
          case 'mess_cleared':
            type = GoalSystem._MESS_CLEARED;
            break;
          case 'cured':
            type = GoalSystem._CURED;
            break;
          case 'married':
            type = GoalSystem._MARRIED;
            break;
          case 'money_at_least':
            type = GoalSystem._MONEY;
            arg = gd.int(gd.get(w, 'amount', 0));
            break;
          case 'room_built':
            type = GoalSystem._ROOM;
            arg = gd.str(gd.get(w, 'room', ''));
            break;
          case 'collected':
            type = GoalSystem._COLLECTED;
            arg = gd.int(gd.get(w, 'count', 0));
            break;
          case 'objects_owned':
          case 'level_reached':
            type = GoalSystem._OTHER;
            break;
        }
      }
      types.push(type);
      args.push(arg);
    }
    pack.goal_table = [ids, types, args, pack.goals];
    return pack.goal_table;
  }

  // Whether the goal's `when` condition holds right now. Unknown types are never met.
  static is_met(world, goal) {
    const w = gd.get(goal, 'when');  // no `{}` default: this runs for every open goal on every step
    if (!gd.isDict(w)) {
      return false;
    }
    switch (gd.str(gd.get(w, 'type', ''))) {
      case 'mess_cleared':
        return gd.int(world.stats['all_clean']) >= 1;
      case 'cured':
        return gd.int(world.stats['cured']) >= 1;
      case 'married':
        return world.married;
      case 'money_at_least':
        return world.money >= gd.int(gd.get(w, 'amount', 0));
      case 'objects_owned':
        // The furniture that is not fixed (`HouseSystem.is_fixed`).
        return GoalSystem._owned(world) >= gd.int(gd.get(w, 'count', 0));
      case 'room_built':
        return world.rooms_built.includes(gd.str(gd.get(w, 'room', '')));
      case 'level_reached': {
        const level = gd.int(gd.get(w, 'level', 0));
        for (const p of world.people) {
          if (p.alive && p.level >= level) {
            return true;
          }
        }
        return false;
      }
      case 'collected':
        return gd.int(world.stats['collected']) >= gd.int(gd.get(w, 'count', 0));
    }
    return false;
  }

  // How many of the world's objects are not fixed, kept on the world while the objects list is
  // the same array with the same size and last uid (objects are only appended with new uids or
  // removed), so the open furniture goal costs nothing on most steps.
  static _owned(world) {
    const objs = world.objects;
    const n = objs.length;
    const last = n > 0 ? gd.int(objs[n - 1].uid) : -1;
    const c = world._owned_ctx;
    if (!gd.is_empty(c) && c[0] === objs && c[1] === n && c[2] === last && c[3] === world.pack.object_types) {
      return c[4];
    }
    const types = world.pack.object_types;
    let owned = 0;
    for (const o of objs) {
      const ot = gd.get(types, o['type']);
      if (ot === null || !gd.bool(gd.get(ot, 'fixed', false))) {
        owned += 1;
      }
    }
    world._owned_ctx = [objs, n, last, types, owned];
    return owned;
  }
}
