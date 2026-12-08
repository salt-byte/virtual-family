// 照 game/kernel/sim/birth_system.gd 逐行翻。
// Pregnancy and birth, configured by the pack's `births` object (off while it is empty, and
// then nothing here draws randomness). Keys, all optional:
// - `fertile_age` [from, to]: the wife's age range (years) in which a couple may conceive
// - `chance_per_day`: chance (0..1) that a couple conceives within a day of the sim clock,
//   times the mood factor (average praise need / 100) and the health factor (lower vital
//   need / 100); none while either is ill or depressed. Tried once an hour.
// - `pregnancy_years`: how long a pregnancy lasts, in years of the pack's clock
// - `beds`: object type ids whose `capacity` adds up to the places to sleep. Everyone alive
//   takes one place and so does every child on the way; with no place left, nobody conceives
//   (the event `births_blocked` says so once each time it starts to block).
// - `surname_from`: "father" (default) or "mother", whose family name the child takes
// - `avoid_tag`: an action tag the pregnant leave alone (heavy work)
// - `drain`: need id -> extra drain per hour while pregnant
// - `guardian`: true to have a relative (a new grown-up) arrive when the last grown-up dies
//   and only children are left
// A child is born as a Person aged 0 with `generation` one above the higher of the parents'
// and `mother` / `father` set; spouses are linked by `FamilySystem.answer_proposal`.
import * as gd from './gd.js';
import { FamilySystem } from './family_system.js';
import { WishSystem } from './wish_system.js';

const isNull = v => v === null || v === undefined;

export class BirthSystem {
  static DEFAULT_FERTILE = [18, 40];

  static enabled(pack) {
    const b = pack.cfg('births');
    return gd.isDict(b) && !gd.is_empty(b);
  }

  static _b(pack) {
    return pack.cfg('births');
  }

  static step(world, dt) {
    const pack = world.pack;
    if (!BirthSystem.enabled(pack) || world.phase !== 'living') {
      return;
    }
    let drain = null;  // read on the first pregnancy (usually there is none)
    let floor_v = 0.0;
    const due = [];
    for (const p of world.people) {
      if (!p.alive || p.pregnant_until <= 0) {
        continue;
      }
      if (world.now >= p.pregnant_until) {
        due.push(p);
        continue;
      }
      if (drain === null) {
        drain = gd.get(BirthSystem._b(pack), 'drain', {});
        floor_v = gd.float(pack.cfg('offline_need_floor'));
      }
      for (const n of Object.keys(drain)) {
        if (gd.has(p.needs, n)) {
          let nv = gd.float(p.needs[n]) - gd.float(drain[n]) * dt / 3600.0;
          if (world.offline) {
            nv = gd.maxf(nv, gd.minf(floor_v, gd.float(p.needs[n])));
          }
          p.needs[n] = gd.clampf(nv, 0.0, 100.0);
        }
      }
    }
    for (const m of due) {
      BirthSystem.give_birth(world, m);
    }
    if (Math.trunc(world.now / 3600) !== Math.trunc((world.now - Math.trunc(dt)) / 3600)) {  // an hour boundary was crossed
      BirthSystem._try_conceive(world);
    }
  }

  // The husband of `w` when the two of them could have a child now (both alive and married to
  // each other, she in the fertile range and not with child already); else null.
  static fertile_husband(world, w) {
    if (!w.alive || w.gender !== 'female' || w.pregnant_until > 0 || w.spouse <= 0) {
      return null;
    }
    const r = gd.get(BirthSystem._b(world.pack), 'fertile_age', BirthSystem.DEFAULT_FERTILE);
    if (w.age < gd.float(r[0]) || w.age >= gd.float(r[1])) {
      return null;
    }
    const h = world.person(w.spouse);
    if (isNull(h) || !h.alive || h.spouse !== w.uid) {
      return null;
    }
    return h;
  }

  // Places to sleep left: the beds' capacity minus everyone alive and every child on the way.
  static free_places(world) {
    const beds = gd.get(BirthSystem._b(world.pack), 'beds', []);
    let cap = 0;
    for (const o of world.objects) {
      if (gd.has(beds, o.type)) {
        cap += gd.int(gd.get(gd.get(world.pack.object_types, o.type, {}), 'capacity', 1));
      }
    }
    let used = 0;
    for (const p of world.people) {
      if (p.alive) {
        used += p.pregnant_until > 0 ? 2 : 1;
      }
    }
    return cap - used;
  }

  // True when some couple could have a child but the beds have no place for one.
  static blocked(world) {
    if (!BirthSystem.enabled(world.pack) || BirthSystem.free_places(world) > 0) {
      return false;
    }
    for (const p of world.people) {
      if (!isNull(BirthSystem.fertile_husband(world, p))) {
        return true;
      }
    }
    return false;
  }

  // The chance that this couple conceives within the next hour.
  static hourly_chance(world, w, h) {
    const pack = world.pack;
    const per_day = gd.clampf(gd.float(gd.get(BirthSystem._b(pack), 'chance_per_day', 0.0)), 0.0, 1.0);
    if (per_day <= 0.0) {
      return 0.0;
    }
    for (const p of [w, h]) {
      if (p.illness !== '' || p.mood === 'depressed') {
        return 0.0;
      }
    }
    // TODO(翻译): pow 用 Math.pow；V8 和 Godot（C 库 pow）在极少数输入上可能差最后一位。
    const base = per_day >= 1.0 ? 1.0 : 1.0 - Math.pow(1.0 - per_day, 1.0 / 24.0);
    let factor = 1.0;
    const mood = gd.str(pack.cfg('praise_need'));
    if (mood !== '') {
      factor *= gd.clampf((gd.float(gd.get(w.needs, mood, 100.0)) + gd.float(gd.get(h.needs, mood, 100.0))) / 200.0, 0.0, 1.0);
    }
    const vital = gd.str(pack.cfg('vital_need'));
    if (vital !== '') {
      factor *= gd.clampf(gd.minf(gd.float(gd.get(w.needs, vital, 100.0)), gd.float(gd.get(h.needs, vital, 100.0))) / 100.0, 0.0, 1.0);
    }
    return base * factor;
  }

  static _try_conceive(world) {
    let stopped = false;
    for (const w of world.people) {
      const h = BirthSystem.fertile_husband(world, w);
      if (isNull(h)) {
        continue;
      }
      if (BirthSystem.free_places(world) <= 0) {
        stopped = true;
        continue;
      }
      const c = BirthSystem.hourly_chance(world, w, h);
      if (c > 0.0 && world.rng.chance(c)) {
        BirthSystem.conceive(world, w, h);
      }
    }
    if (stopped && !world.birth_blocked) {
      world.emit('births_blocked');
    }
    world.birth_blocked = stopped;
  }

  // `w` is with child by `h`; the child is due after the pack's `pregnancy_years`.
  static conceive(world, w, h) {
    const years = gd.float(gd.get(BirthSystem._b(world.pack), 'pregnancy_years', 0.75));
    const span = gd.maxi(Math.trunc(years * gd.float(world.pack.cfg('hours_per_year')) * 3600.0), world.step_s);
    w.pregnant_until = world.now + span;
    w.pregnant_by = !isNull(h) ? h.uid : 0;
    world.emit('conceived', { person: w.uid });
  }

  // The child of `m` is born: a new person aged 0 in the house; returns them.
  static give_birth(world, m) {
    const f = world.person(m.pregnant_by);
    const b = BirthSystem._b(world.pack);
    const child = FamilySystem.make_person(world, [0.0, 0.0]);
    child.age = 0.0;
    // A name nobody alive in the house already has, when the pack has one left.
    const taken = {};
    for (const p of world.people) {
      if (p.alive) {
        taken[p.given] = true;
      }
    }
    if (gd.has(taken, child.given)) {
      const pool = gd.get(world.pack.names, child.gender, []).filter(n => !gd.has(taken, gd.str(n)));
      if (!gd.is_empty(pool)) {
        child.given = gd.str(world.rng.pick(pool));
      }
    }
    const from = (gd.str(gd.get(b, 'surname_from', 'father')) === 'father' && !isNull(f)) ? f : m;
    child.family = from.family;
    child.generation = gd.maxi(m.generation, !isNull(f) ? f.generation : 0) + 1;
    child.mother = m.uid;
    child.father = !isNull(f) ? f.uid : 0;
    world.add_person(child);
    m.pregnant_until = 0;
    m.pregnant_by = 0;
    world.emit('born', { person: child.uid, mother: m.uid, father: child.father });
    WishSystem.on_birth(world, m);
    if (!isNull(f)) {
      WishSystem.on_birth(world, f);
    }
    return child;
  }

  // A person just died. With `guardian` on, when nobody grown-up is left but children are, a
  // relative of the house arrives to bring them up.
  static on_death(world, _dead) {
    if (!BirthSystem.enabled(world.pack) || !gd.bool(gd.get(BirthSystem._b(world.pack), 'guardian', false)) || world.phase !== 'living') {
      return;
    }
    const young = [];
    for (const p of world.people) {
      if (!p.alive) {
        continue;
      }
      if (['adult', 'elder'].includes(p.stage(world.pack))) {
        return;
      }
      young.push(p);
    }
    if (gd.is_empty(young)) {
      return;
    }
    const r = FamilySystem.make_person(world, world.pack.cfg('adopt_age'));
    let top = 0;
    for (const p of young) {
      top = gd.maxi(top, p.generation);
    }
    r.family = young[0].family;
    r.generation = gd.maxi(top - 1, 0);
    world.add_person(r);
    world.emit('relative_arrived', { person: r.uid });
  }

  // True when `p` could wish for a child: grown-up, married to someone alive, and the couple
  // able to have one (she is in the fertile range and not with child already).
  static could_want_child(world, p) {
    if (!BirthSystem.enabled(world.pack) || p.spouse <= 0 || !['adult', 'elder'].includes(p.stage(world.pack))) {
      return false;
    }
    const other = world.person(p.spouse);
    if (isNull(other)) {
      return false;
    }
    const w = p.gender === 'female' ? p : other;
    return !isNull(BirthSystem.fertile_husband(world, w));
  }
}
