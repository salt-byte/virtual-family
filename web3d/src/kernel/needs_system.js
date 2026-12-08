// 照 game/kernel/sim/needs_system.gd 逐行翻。
// Drains needs, ages people, and ends lives (neglect while online, old age always).
import * as gd from './gd.js';
import { WeatherSystem } from './weather_system.js';
import { LivelihoodSystem } from './livelihood_system.js';
import { LookSystem } from './look_system.js';

export class NeedsSystem {
  // [need ids, their drains per hour, then for the needs with a `when_empty`: their ids, the
  // need each drains, and by how much an hour, then need id -> position in the ids, and the
  // positions of the `when_empty` ids and of the needs they drain (-1: not a pack need), then
  // `_busy_table`], in pack order; built once per pack.
  static _table(pack) {
    if (pack.needs_table.length < 9 || pack.needs_table[0].length !== gd.size(pack.needs)) {
      const ids = [];
      const drains = [];   // PackedFloat64Array
      const e_ids = [];
      const e_others = [];
      const e_rates = [];  // PackedFloat64Array
      for (const nid of Object.keys(pack.needs)) {
        ids.push(gd.str(nid));
        drains.push(gd.float(pack.needs[nid]['drain_per_hour']));
        const we = pack.needs[nid]['when_empty'];
        if (!gd.is_empty(we)) {
          e_ids.push(gd.str(nid));
          e_others.push(gd.str(we['need']));
          e_rates.push(gd.float(we['per_hour']));
        }
      }
      const pos = {};
      for (let k = 0; k < ids.length; k++) {
        pos[ids[k]] = k;
      }
      const e_pos = [];  // PackedInt32Array
      const o_pos = [];  // PackedInt32Array
      for (let k = 0; k < e_ids.length; k++) {
        e_pos.push(gd.int(gd.get(pos, e_ids[k], -1)));
        o_pos.push(gd.int(gd.get(pos, e_others[k], -1)));
      }
      pack.needs_table = [ids, drains, e_ids, e_others, e_rates, pos, e_pos, o_pos, NeedsSystem._busy_table(pack)];
    }
    return pack.needs_table;
  }

  // What the needs' `extra_drain` and `low` add, worked out once per pack:
  // {on, by_action: action id -> [[need, per hour], ...], wet: [[need, per hour], ...],
  // low: [[need, below, {other need: per hour}, illness factor], ...], outdoors}.
  static _busy_table(pack) {
    const by_action = {};
    const wet = [];
    const low = [];
    for (const nid of Object.keys(pack.needs)) {
      const n = pack.needs[nid];
      for (const r of gd.get(n, 'extra_drain', [])) {
        const rate = gd.float(gd.get(r, 'per_hour', 0.0));
        if (rate === 0.0) {
          continue;
        }
        if (gd.truthy(gd.get(r, 'wet', false))) {
          wet.push([gd.str(nid), rate]);
          continue;
        }
        for (const aid of Object.keys(pack.actions)) {
          if (NeedsSystem.rule_fits(r, pack.actions[aid])) {
            if (!gd.has(by_action, aid)) {
              by_action[aid] = [];
            }
            by_action[aid].push([gd.str(nid), rate]);
          }
        }
      }
      const lo = gd.get(n, 'low', {});
      if (!gd.is_empty(lo)) {
        low.push([gd.str(nid), gd.float(gd.get(lo, 'below', 0.0)), gd.get(lo, 'drain', {}), gd.float(gd.get(lo, 'illness_factor', 1.0))]);
      }
    }
    const outdoors = {};  // action id -> true for those done out of doors (for `wet` rules)
    if (wet.length !== 0) {
      for (const aid of Object.keys(pack.actions)) {
        if (WeatherSystem.place_kind(pack, pack.actions[aid]) > 0) {
          outdoors[aid] = true;
        }
      }
    }
    return {
      on: !(gd.is_empty(by_action) && wet.length === 0 && low.length === 0),
      by_action: by_action, wet: wet, low: low, outdoors: outdoors,
    };
  }

  // Whether an `extra_drain` rule (not a wet one) fits action `a`.
  static rule_fits(r, a) {
    if (gd.truthy(gd.get(r, 'work', false)) && !gd.is_empty(a['work'])) {
      return true;
    }
    if (gd.truthy(gd.get(r, 'cleans', false)) && gd.str(a['cleans']) !== '') {
      return true;
    }
    if (gd.truthy(gd.get(r, 'picks', false)) && gd.truthy(a['picks'])) {
      return true;
    }
    if (gd.truthy(gd.get(r, 'tends', false)) && !gd.is_empty(gd.get(a, 'tends', {}))) {
      return true;
    }
    if (gd.truthy(gd.get(r, 'pet', false)) && !gd.is_empty(gd.get(a, 'pet', {})) && !gd.truthy(gd.get(a['pet'], 'watch', false))) {
      return true;
    }
    if (gd.truthy(gd.get(r, 'eats', false)) && !gd.is_empty(gd.get(a, 'eats', []))) {
      return true;
    }
    if (gd.has(gd.get(r, 'actions', []), a['id'])) {
      return true;
    }
    for (const t of gd.get(r, 'tags', [])) {
      if (gd.has(gd.get(a, 'tags', []), t)) {
        return true;
      }
    }
    return false;
  }

  // The factor on `p`'s chance of falling ill from their needs that are low (1.0: none, and
  // always while the player is away).
  static illness_factor(world, p) {
    let f = 1.0;
    if (world.offline) {
      return f;
    }
    const busy = NeedsSystem._table(world.pack)[8];
    for (const l of busy['low']) {
      const v = gd.get(p.needs, l[0]);
      if (v !== null && gd.float(v) < gd.float(l[1])) {
        f *= gd.float(l[3]);
      }
    }
    return f;
  }

  // The drains `extra_drain` and `low` add over `dt` seconds, from what `p` is doing now.
  // Runs once per game minute, and keeps `p.ill_factor` up to date.
  static _busy(world, p, busy, dt, raining) {
    p.ill_factor = NeedsSystem.illness_factor(world, p);
    const needs = p.needs;
    if (!gd.is_empty(p.current)) {
      const list = gd.get(busy['by_action'], p.current['action']);
      if (list !== null) {
        for (const r of list) {
          const v = gd.get(needs, r[0]);
          if (v !== null) {
            needs[r[0]] = gd.clampf(gd.float(v) - gd.float(r[1]) * dt / 3600.0, 0.0, 100.0);
          }
        }
      }
      if (raining && gd.has(busy['outdoors'], p.current['action'])) {
        for (const r of busy['wet']) {
          const v = gd.get(needs, r[0]);
          if (v !== null) {
            needs[r[0]] = gd.clampf(gd.float(v) - gd.float(r[1]) * dt / 3600.0, 0.0, 100.0);
          }
        }
      }
    }
    if (world.offline) {
      return;
    }
    for (const l of busy['low']) {
      const v = gd.get(needs, l[0]);
      if (v === null || gd.float(v) >= gd.float(l[1])) {
        continue;
      }
      const drain = l[2];
      for (const o of Object.keys(drain)) {
        const ov = gd.get(needs, o);
        if (ov !== null) {
          needs[o] = gd.clampf(gd.float(ov) - gd.float(drain[o]) * dt / 3600.0, 0.0, 100.0);
        }
      }
    }
  }

  static step(world, dt) {
    const pack = world.pack;
    const vital = gd.str(pack.cfg('vital_need'));
    const floor_v = gd.float(pack.cfg('offline_need_floor'));
    const age_per_step = dt / (gd.float(pack.cfg('hours_per_year')) * 3600.0);
    const praise_need = gd.str(pack.cfg('praise_need'));
    const praise_drain = gd.float(pack.cfg('praise_decay_per_hour')) * dt / 3600.0;
    const grown = LivelihoodSystem.has_choice(pack) ? LivelihoodSystem.adult_age(pack) : -1.0;
    const t = NeedsSystem._table(pack);
    const ids = t[0];
    const drains = t[1];
    const empty_ids = t[2];
    const empty_others = t[3];
    const empty_rates = t[4];
    const busy = t[8];
    let busy_on = gd.truthy(busy['on']);
    // The busy drains run on the step that starts a game minute, for the whole minute.
    if (busy_on && world.now % 60 >= Math.trunc(dt)) {
      busy_on = false;
    }
    const busy_dt = gd.maxf(dt, 60.0);
    const raining = busy_on && busy['wet'].length !== 0
      && gd.truthy(gd.get(WeatherSystem.weather_entry(pack, world.weather), 'wet', false));
    const empty_pos = t[6];
    const other_pos = t[7];
    const praise_pos = gd.int(gd.get(t[5], praise_need, -1));
    const n = ids.length;
    // Each person's pack needs are worked on in `vals` and written back once.
    const vals = new Float64Array(n);
    const here = new Uint8Array(n);
    for (const p of world.people) {
      if (!p.alive) {
        continue;
      }
      const needs = p.needs;
      let held = 0;
      for (let k = 0; k < n; k++) {
        const nv = gd.get(needs, ids[k]);
        if (nv !== null) {
          vals[k] = gd.clampf(gd.float(nv) - drains[k] * dt / 3600.0, 0.0, 100.0);
          here[k] = 1;
          held += 1;
        } else {
          here[k] = 0;
        }
      }
      if (praise_pos >= 0) {
        if (here[praise_pos] === 1) {
          vals[praise_pos] = gd.clampf(vals[praise_pos] - praise_drain, 0.0, 100.0);
        }
      } else if (praise_need !== '' && gd.has(needs, praise_need)) {
        needs[praise_need] = gd.clampf(gd.float(needs[praise_need]) - praise_drain, 0.0, 100.0);
      }
      for (let k = 0; k < empty_ids.length; k++) {
        const ep = empty_pos[k];
        const ev = ep >= 0 ? (here[ep] === 1 ? vals[ep] : null) : gd.get(needs, empty_ids[k]);
        if (ev === null || gd.float(ev) > 0.0) {
          continue;
        }
        const op = other_pos[k];
        if (op >= 0) {
          if (here[op] === 1) {
            vals[op] = gd.clampf(vals[op] - empty_rates[k] * dt / 3600.0, 0.0, 100.0);
          }
        } else {
          const ov = gd.get(needs, empty_others[k]);
          if (ov !== null) {
            needs[empty_others[k]] = gd.clampf(gd.float(ov) - empty_rates[k] * dt / 3600.0, 0.0, 100.0);
          }
        }
      }
      const offline = world.offline;
      for (let k = 0; k < n; k++) {
        if (here[k] === 1) {
          needs[ids[k]] = offline ? gd.maxf(vals[k], floor_v) : vals[k];
        }
      }
      if (offline && gd.size(needs) !== held) {  // needs that are not the pack's
        for (const nid of Object.keys(needs)) {
          needs[nid] = gd.maxf(gd.float(needs[nid]), floor_v);
        }
      }
      if (busy_on) {
        NeedsSystem._busy(world, p, busy, busy_dt, raining);
        if (offline) {
          for (const nid of Object.keys(needs)) {
            needs[nid] = gd.maxf(gd.float(needs[nid]), floor_v);
          }
        }
      }
      const was = p.age;
      p.age += age_per_step;
      if (grown >= 0.0 && was < grown && p.age >= grown) {
        LivelihoodSystem.come_of_age(world, p);
      }
      if (p.look !== '' && world.pack.stage_of(was) !== world.pack.stage_of(p.age)) {
        LookSystem.ensure(world, p);  // grown up or grown old: a look for the new stage
      }
      if (vital !== '' && gd.has(p.needs, vital) && gd.float(p.needs[vital]) <= 0.0) {
        world.kill_person(p, 'neglect');
      } else if (p.age >= p.lifespan) {
        world.kill_person(p, 'old_age');
      }
    }
  }
}
