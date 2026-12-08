// 照译 game/kernel/sim/mess_system.gd
// Mess in the house: random spawns, a per-step penalty on everyone alive, and cleaning.
// A mess is "claimed" while a living person's current action targets it.
//
// Vector2i 在 JS 里用 {x, y} 普通对象表示（spawn 的 `at`）。
import * as gd from './gd.js';
import { EconomySystem } from './economy_system.js';
import { AutonomySystem } from './autonomy_system.js';

export class MessSystem {
  static step(world, dt) {
    MessSystem._apply_penalties(world, dt);
    // A type that never appears by itself (it comes from something else) draws nothing, so
    // only the types with a `spawn_per_day` above 0 are looked at, in pack order.
    const t = MessSystem._spawning(world.pack);
    const ids = t[2];
    const per_day = t[3];
    for (let k = 0; k < ids.length; k++) {
      const per_step = per_day[k] / 1440.0 * (dt / 60.0);
      if (per_step > 0.0 && world.rng.chance(per_step)) {
        MessSystem.spawn(world, ids[k]);
      }
    }
  }

  // [mess types, their count, ids of the types with `spawn_per_day` above 0, those rates], kept
  // on the pack while `mess_types` is the same dictionary with the same size (a pack's content
  // does not change once worlds use it).
  static _spawning(pack) {
    const t = pack.mess_spawning;
    if (!gd.is_empty(t) && t[0] === pack.mess_types && t[1] === gd.size(pack.mess_types)) {
      return t;
    }
    const ids = [];
    const per_day = [];
    for (const id of Object.keys(pack.mess_types)) {
      const n = gd.float(gd.get(pack.mess_types[id], 'spawn_per_day', 0));
      if (n > 0.0) {
        ids.push(gd.str(id));
        per_day.push(n);
      }
    }
    pack.mess_spawning = [pack.mess_types, gd.size(pack.mess_types), ids, per_day];
    return pack.mess_spawning;
  }

  // Adds one mess of `type` and returns its uid, or -1 when the type is unknown or no suitable
  // room exists. `room` "" picks a random built room of the matching kind (outdoor or indoor),
  // never a place `outside` the house. `at` (inside `room`) puts it on that cell instead of a
  // random one.
  static spawn(world, type, room = '', at = { x: -1, y: -1 }) {
    const mt = gd.get(world.pack.mess_types, type, {});
    if (gd.is_empty(mt)) {
      return -1;
    }
    const outdoor = gd.bool(gd.get(mt, 'outdoor', false));
    if (room === '' || !world.rooms_built.includes(room)) {
      const ok = world.rooms_built.filter(r => gd.bool(world.pack.rooms[r]['outdoor']) === outdoor
        && !gd.bool(world.pack.rooms[r]['outside']));
      if (ok.length === 0) {
        return -1;
      }
      room = gd.str(world.rng.pick(ok));
    }
    const r = world.pack.rooms[room];
    const uid = world.next_uid();
    if (at.x < 0 || at.y < 0 || at.x >= gd.int(r['w']) || at.y >= gd.int(r['h'])) {
      // 原文 Vector2i(randi_range(w), randi_range(h))：参数从左到右求值，先 x 后 y
      const ax = world.rng.randi_range(0, gd.int(r['w']) - 1);
      const ay = world.rng.randi_range(0, gd.int(r['h']) - 1);
      at = { x: ax, y: ay };
    }
    world.messes.push({ uid: uid, type: type, room: room, x: at.x, y: at.y });
    world.emit('mess_spawned', { uid: uid, kind: type, room: room });
    return uid;
  }

  // Removes a mess and counts it. Unknown uids are ignored. `by` is the uid of whoever
  // cleaned it (-1: nobody in particular). The last mess gone pays the pack's `clean_reward`,
  // at most once per local day. Without `pay_scrap` its scrap waits until it is carried away
  // (see `CarrySystem`).
  static clean(world, uid, by = -1, pay_scrap = true) {
    for (let i = 0; i < world.messes.length; i++) {
      if (world.messes[i].uid !== uid) {
        continue;
      }
      const type = gd.str(world.messes[i].type);
      world.messes.splice(i, 1);
      world.stats['mess_cleaned'] = gd.int(world.stats['mess_cleaned']) + 1;
      world.emit('mess_cleaned', { uid: uid });
      if (pay_scrap) {
        MessSystem.scrap(world, type, by);
      }
      if (world.messes.length === 0) {
        world.stats['all_clean'] = gd.int(world.stats['all_clean']) + 1;
        MessSystem._reward(world, by);
      }
      return;
    }
  }

  // Litter worth something (`scrap`: {value, chance}): whoever picked it up sells it for
  // `value` coins with that chance. Types without `scrap` draw nothing.
  static scrap(world, type, by) {
    const sc = gd.get(gd.get(world.pack.mess_types, type, {}), 'scrap');
    if (!gd.isDict(sc) || gd.is_empty(sc) || by < 0) {
      return;
    }
    const value = gd.int(gd.get(sc, 'value', 0));
    if (value > 0 && world.rng.chance(gd.float(gd.get(sc, 'chance', 1.0)))) {
      EconomySystem.earn(world, value, 'scrap', by);
    }
  }

  // The pay for a house made clean: `clean_reward.amount` coins, once per local day.
  static _reward(world, by) {
    const amount = gd.int(gd.get(world.pack.cfg('clean_reward'), 'amount', 0));
    if (amount <= 0) {
      return;
    }
    const day = Math.floor((world.now + world.utc_offset) / 86400.0);
    if (day === world.clean_paid_day) {
      return;
    }
    world.clean_paid_day = day;
    EconomySystem.earn(world, amount, 'tidy_house');
    world.emit('clean_reward', { amount: amount, person: by });
  }

  // The mess with this uid, or {} when missing.
  static find(world, uid) {
    for (const m of world.messes) {
      if (m.uid === uid) {
        return m;
      }
    }
    return {};
  }

  // True when a living person other than `except` is on their way to / cleaning this mess.
  static claimed_by_other(world, uid, except) {
    return AutonomySystem.target_claimed(world, uid, 'mess', except);
  }

  // First mess of `type` (stable order) that nobody but `p` has claimed, else -1.
  static first_free(world, type, p) {
    for (const m of world.messes) {
      if (m.type === type && !MessSystem.claimed_by_other(world, m.uid, p)) {
        return m.uid;
      }
    }
    return -1;
  }

  static _apply_penalties(world, dt) {
    if (world.messes.length === 0) {
      return;
    }
    const floor_v = gd.float(world.pack.cfg('offline_need_floor'));
    // mess type -> [need ids, amounts per hour], read once per pack (same arithmetic as reading
    // the penalty dictionary each time).
    const pen = world.pack.mess_penalties;
    if (gd.size(pen) !== gd.size(world.pack.mess_types)) {
      for (const k of Object.keys(pen)) delete pen[k];  // pen.clear()（就地清空，pack 上是同一个对象）
      for (const id of Object.keys(world.pack.mess_types)) {
        const penalty = gd.get(world.pack.mess_types[id], 'penalty', {});
        const ids = [];
        const amounts = [];
        for (const nid of Object.keys(penalty)) {
          ids.push(gd.str(nid));
          amounts.push(Math.abs(gd.float(penalty[nid])));
        }
        pen[id] = [ids, amounts];
      }
    }
    for (const m of world.messes) {
      const pr = pen[m.type];
      const ids = pr[0];
      const amounts = pr[1];
      for (const p of world.people) {
        if (!p.alive) {
          continue;
        }
        const needs = p.needs;
        for (let k = 0; k < ids.length; k++) {
          const nid = ids[k];
          const v = gd.get(needs, nid);
          if (v !== null) {
            needs[nid] = gd.clampf(gd.float(v) - amounts[k] * dt / 3600.0, 0.0, 100.0);
            if (world.offline) {
              needs[nid] = Math.max(gd.float(needs[nid]), floor_v);
            }
          }
        }
      }
    }
  }
}
