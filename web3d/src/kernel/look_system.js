// 照 game/kernel/sim/look_system.gd 逐行翻。
// Which of the pack's looks a person wears (`Person.look`). The choice is drawn from a
// generator seeded by the person's own drawn traits, so it is repeatable and leaves the
// world's random sequence untouched.
import * as gd from './gd.js';
import { SimRng } from './sim_rng.js';
import { LivelihoodSystem } from './livelihood_system.js';

export class LookSystem {
  static CHILD = 'child';
  // How much more likely a look is when its livelihoods include the person's track, and when
  // it is the same-sex parent's.
  static TRACK_WEIGHT = 4.0;
  static PARENT_WEIGHT = 3.0;

  // The pack's looks, as listed (valid entries only).
  static looks(pack) {
    const out = [];
    const list = (pack !== null && pack !== undefined) ? pack.cfg('looks') : null;
    if (!Array.isArray(list)) {
      return out;
    }
    for (const e of list) {
      if (gd.isDict(e) && typeof gd.get(e, 'id') === 'string' && typeof gd.get(e, 'sex') === 'string' && typeof gd.get(e, 'stage') === 'string') {
        out.push(e);
      }
    }
    return out;
  }

  static entry(pack, id) {
    for (const e of LookSystem.looks(pack)) {
      if (gd.str(e['id']) === id) {
        return e;
      }
    }
    return {};
  }

  // The kind of look `p` should wear now: CHILD before the grown-up stages, else the stage id.
  static wanted(world, p) {
    const adult = LivelihoodSystem.adult_age(world.pack);
    if (adult >= 0.0 && p.age < adult) {
      return LookSystem.CHILD;
    }
    return p.stage(world.pack);
  }

  // Gives a newcomer a look (packs with looks only). Call once a person's sex and age are set.
  static assign(world, p) {
    if (LookSystem.looks(world.pack).length === 0) {
      return;
    }
    p.look = LookSystem.CHILD;
    LookSystem._update(world, p);
  }

  // Keeps the look in step with sex and stage; nothing for "" (old saves, packs without looks).
  static ensure(world, p) {
    if (p.look === '') {
      return;
    }
    LookSystem._update(world, p);
  }

  static _update(world, p) {
    const want = LookSystem.wanted(world, p);
    if (want === LookSystem.CHILD) {
      if (p.look !== LookSystem.CHILD && gd.is_empty(LookSystem.entry(world.pack, p.look))) {
        p.look = LookSystem.CHILD;
      }
      return;
    }
    const cur = LookSystem.entry(world.pack, p.look);
    if (!gd.is_empty(cur) && gd.str(cur['sex']) === p.gender && gd.str(cur['stage']) === want) {
      return;
    }
    const pool = [];
    const weights = [];
    const parent = LookSystem._parent_look(world, p);
    for (const e of LookSystem.looks(world.pack)) {
      if (gd.str(e['sex']) !== p.gender || gd.str(e['stage']) !== want) {
        continue;
      }
      let wgt = 1.0;
      if (p.track !== '' && gd.has(gd.get(e, 'livelihoods', []), p.track)) {
        wgt *= LookSystem.TRACK_WEIGHT;
      }
      if (gd.str(e['id']) === parent) {
        wgt *= LookSystem.PARENT_WEIGHT;
      }
      pool.push(gd.str(e['id']));
      weights.push(wgt);
    }
    if (pool.length === 0) {
      // No look of this stage for them: keep a grown-up one if they have it, else the stage's
      // own picture.
      if (gd.is_empty(cur) || gd.str(cur['sex']) !== p.gender) {
        p.look = LookSystem.CHILD;
      }
      return;
    }
    // aptitude、lifespan 在 Person 里是 float：按 Godot 的浮点写法（25.0）拼进种子字符串。
    const rng = new SimRng(gd.hash(gd.format('%s|%s|%s|%s|%s|%s', [p.given, p.family, p.gender, gd.F(p.aptitude), gd.F(p.lifespan), want])));
    p.look = gd.str(rng.weighted_pick(pool, weights));
  }

  // The same-sex parent's look ("" when none is known).
  static _parent_look(world, p) {
    const uid = p.gender === 'male' ? p.father : p.mother;
    if (uid <= 0) {
      return '';
    }
    for (const q of world.people) {
      if (q.uid === uid) {
        return q.look;
      }
    }
    return '';
  }
}
