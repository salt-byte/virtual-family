// 照 game/kernel/sim/family_system.gd 逐行翻。
// The game's beginning and its matchmaker: candidates to adopt, then marriage proposals
// while exactly one unmarried adult lives in the house (with births on: for each grown-up
// who never married, one at a time; the proposal names them in `for`). The spouse moves in,
// takes the house's family name, and the two are linked (`Person.spouse`).
// Commands: adopt, reroll, answer_proposal.
import * as gd from './gd.js';
import { Person } from './person.js';
import { SimRng } from './sim_rng.js';
import { LivelihoodSystem } from './livelihood_system.js';
import { LookSystem } from './look_system.js';
import { ServiceSystem } from './service_system.js';
import { Commands } from './commands.js';
import { HouseSystem } from './house_system.js';
import { LivestockSystem } from './livestock_system.js';
import { EconomySystem } from './economy_system.js';
import { WishSystem } from './wish_system.js';
import { BirthSystem } from './birth_system.js';

// Person.to_dict 里在 GDScript 是 float 的字段（见 person.gd 的成员声明）；
// needs、habits 的值也都是 float（make_person / from_dict 里都 float() 过）。
const PERSON_FLOAT_FIELDS = ['age', 'lifespan', 'progress', 'aptitude', 'work_carry'];
const PERSON_FLOAT_MAPS = ['needs', 'habits'];

// str(world.candidate)：按 Person.to_dict 的字段类型把 float 包成 gd.F，再交给 gd.str，
// 这样和 Godot 的 str(Dictionary) 一字不差（25.0 写成 "25.0"）。键的顺序照字典原样。
function _person_dict_str(d) {
  const o = {};
  for (const k of Object.keys(d)) {
    const v = d[k];
    if (PERSON_FLOAT_FIELDS.includes(k) && typeof v === 'number') {
      o[k] = gd.F(v);
    } else if (PERSON_FLOAT_MAPS.includes(k) && gd.isDict(v)) {
      const m = {};
      for (const nk of Object.keys(v)) m[nk] = (typeof v[nk] === 'number' || v[nk] instanceof gd.GFloat) ? gd.F(v[nk]) : v[nk];
      o[k] = m;
    } else {
      o[k] = v;
    }
  }
  return gd.str(o);
}

export class FamilySystem {
  // How many people are on offer at once while adopting.
  static CHOICES = 3;

  // A random person with a pack name, a livelihood track at level 0 (see `LivelihoodSystem`
  // for packs with several), and start-value needs.
  static make_person(world, age_range) {
    const names = world.pack.names;
    const p = new Person();
    p.gender = gd.str(world.rng.pick(['male', 'female']));
    p.given = gd.str(world.rng.pick(gd.get(names, p.gender, [])));
    p.family = gd.str(world.rng.pick(gd.get(names, 'family', [])));
    p.age = FamilySystem._range_f(world, age_range);
    const choose = LivelihoodSystem.has_choice(world.pack);
    if (!choose) {
      p.track = gd.str(world.rng.pick(Object.keys(world.pack.livelihoods)));
    }
    p.level = 0;
    p.aptitude = 0.6 + world.rng.randf() * 0.8;
    const tags = gd.duplicate(gd.get(names, 'tags', []));
    p.likes = FamilySystem._take_tags(world, tags);
    p.dislikes = FamilySystem._take_tags(world, tags);
    // With a choice of livelihoods a grown-up arrives with the one their tags point to;
    // a child has none until coming of age.
    if (choose && p.age >= LivelihoodSystem.adult_age(world.pack)) {
      p.track = LivelihoodSystem.track_for_likes(world, p.likes, p.dislikes);
    }
    p.lifespan = FamilySystem._range_f(world, world.pack.cfg('lifespan'));
    for (const nid of Object.keys(world.pack.needs)) {
      p.needs[nid] = gd.float(world.pack.needs[nid]['start']);
    }
    LookSystem.assign(world, p);
    return p;
  }

  // Draws 0-2 tags out of `pool`, removing them so likes and dislikes never overlap.
  static _take_tags(world, pool) {
    const out = [];
    const n = world.rng.randi_range(0, gd.mini(2, pool.length));
    for (let i = 0; i < n; i++) {
      const t = world.rng.pick(pool);
      gd.erase(pool, t);
      out.push(t);
    }
    return out;
  }

  static _range_f(world, r) {
    return gd.float(r[0]) + world.rng.randf() * (gd.float(r[1]) - gd.float(r[0]));
  }

  // Puts `CHOICES` people on offer, aged in `age_range` (default the pack's `adopt_age`).
  static new_candidate(world, age_range = null) {
    const ages = Array.isArray(age_range) ? age_range : world.pack.cfg('adopt_age');
    world.candidate = FamilySystem.make_person(world, ages).to_dict();
    // The others on offer come from a die of their own, seeded by the first: the world's
    // dice roll exactly as they did with one candidate.
    world.candidates = [world.candidate];
    const keep = world.rng;
    world.rng = new SimRng(gd.hash(_person_dict_str(world.candidate)));
    for (let i = 0; i < FamilySystem.CHOICES - 1; i++) {
      world.candidates.push(FamilySystem.make_person(world, ages).to_dict());
    }
    world.rng = keep;
  }

  static reroll(world, _cmd) {
    if (world.phase === 'living') {
      return ServiceSystem.reroll_candidate(world);
    }
    if (world.phase === 'over') {
      world.people.length = 0;
      world.proposals.length = 0;
      for (const k of Object.keys(world.income_carry)) delete world.income_carry[k];  // int 键
      world.married = false;
      world.declined_once = false;
      world.adopt_service = '';
      world.phase = 'adopting';
    }
    FamilySystem.new_candidate(world);
    return Commands.success();
  }

  // Command {pick?}: takes in the candidate at `pick` in `candidates` (default the first).
  // While living, a candidate offered by a service is taken in (and paid for) there.
  static adopt(world, cmd) {
    const pick = gd.int(gd.get(cmd, 'pick', 0));
    if (pick > 0 && pick < world.candidates.length) {
      world.candidate = world.candidates[pick];
    }
    if (world.phase === 'living') {
      return ServiceSystem.adopt_candidate(world);
    }
    const p = Person.from_dict(world.candidate);
    world.add_person(p);
    world.candidate = {};
    world.candidates = [];
    if (!world.adopted_once) {
      world.adopted_once = true;
      world.money = gd.int(world.pack.cfg('start_money'));
      for (const o of world.pack.cfg('start_objects')) {
        world.add_object(gd.str(o['type']), gd.str(o['room']), gd.int(o['x']), gd.int(o['y']));
      }
      for (const room of gd.duplicate(world.rooms_built)) {
        HouseSystem.place_props(world, room);
      }
      LivestockSystem.start(world);
    }
    world.phase = 'living';
    world.next_proposal_at = world.now + gd.int(world.pack.cfg('proposal_first_min')) * 60;
    return Commands.success({ person: p.uid });
  }

  static answer_proposal(world, cmd) {
    const id = gd.int(gd.get(cmd, 'id', -1));
    let idx = -1;
    for (let i = 0; i < world.proposals.length; i++) {
      if (gd.int(world.proposals[i]['id']) === id) {
        idx = i;
      }
    }
    if (idx < 0) {
      return Commands.fail('no_proposal');
    }
    const pr = world.proposals[idx];
    if (!gd.bool(gd.get(cmd, 'accept', false))) {
      world.proposals.splice(idx, 1);
      let minutes = gd.int(world.pack.cfg('proposal_interval_hours')) * 60;
      if (!world.declined_once) {
        world.declined_once = true;
        minutes = gd.int(world.pack.cfg('proposal_after_decline_min'));
      }
      world.next_proposal_at = world.now + minutes * 60;
      return Commands.success();
    }
    const spouse = Person.from_dict(pr['person']);
    let head = FamilySystem._lone_adult(world);
    if (gd.has(pr, 'for')) {
      head = world.person(gd.int(pr['for']));
      if (head === null || head === undefined || !head.alive || head.spouse !== 0) {
        world.proposals.splice(idx, 1);
        return Commands.fail('no_proposal');
      }
    }
    if (head !== null && head !== undefined) {
      spouse.family = head.family;
    }
    world.add_person(spouse);
    if (head !== null && head !== undefined) {
      head.spouse = spouse.uid;
      spouse.spouse = head.uid;
    }
    EconomySystem.earn(world, gd.int(pr['savings']), 'savings');
    world.married = true;
    world.proposals.length = 0;
    world.emit('married', { person: spouse.uid });
    WishSystem.on_married(world, head);
    return Commands.success({ person: spouse.uid });
  }

  static step(world, _dt) {
    if (world.phase !== 'living') {
      return;
    }
    for (const pr of gd.duplicate(world.proposals)) {
      if (world.now >= gd.int(pr['expires_at'])) {
        gd.erase(world.proposals, pr);
        world.next_proposal_at = world.now + gd.int(world.pack.cfg('proposal_interval_hours')) * 3600;
        world.emit('proposal_expired', { id: pr['id'] });
      }
    }
    if (!gd.is_empty(world.proposals) || world.now < world.next_proposal_at) {
      return;
    }
    const head = FamilySystem.proposal_target(world);
    if (head === null || head === undefined) {
      return;
    }
    const person = FamilySystem.make_person(world, world.pack.cfg('adopt_age'));
    person.gender = head.gender === 'male' ? 'female' : 'male';
    person.given = gd.str(world.rng.pick(gd.get(world.pack.names, person.gender, [])));
    LookSystem.ensure(world, person);
    const id = world.next_uid();
    const pr = {
      id: id, person: person.to_dict(),
      savings: world.rng.randi_range(0, gd.int(world.pack.cfg('start_money'))),
      expires_at: world.now + gd.int(world.pack.cfg('proposal_ttl_hours')) * 3600,
    };
    if (BirthSystem.enabled(world.pack)) {
      pr['for'] = head.uid;
    }
    world.proposals.push(pr);
    world.emit('proposal_arrived', { id: id });
  }

  // Whom the next proposal is for: without births, the lone grown-up of a household that has
  // had no wedding; with births, the first living adult (not yet an elder) who never married.
  // null for nobody.
  static proposal_target(world) {
    if (!BirthSystem.enabled(world.pack)) {
      return world.married ? null : FamilySystem._lone_adult(world);
    }
    for (const p of world.people) {
      if (p.alive && p.spouse === 0 && p.stage(world.pack) === 'adult') {
        return p;
      }
    }
    return null;
  }

  // The only living adult (stage adult or elder), or null when there are none or several.
  static _lone_adult(world) {
    let found = null;
    for (const p of world.people) {
      if (!p.alive || !['adult', 'elder'].includes(p.stage(world.pack))) {
        continue;
      }
      if (found !== null) {
        return null;
      }
      found = p;
    }
    return found;
  }

  // True when someone of the family has died (they stay in `people` as the family's record).
  static has_dead(world) {
    for (const p of world.people) {
      if (!p.alive) {
        return true;
      }
    }
    return false;
  }

  // The dead person `p` remembers first: a parent, then their spouse, then a child, then the
  // other dead in the order they came into the family; null when nobody has died.
  static remembered(world, p) {
    for (const uid of [p.father, p.mother, p.spouse]) {
      const q = uid > 0 ? world.person(uid) : null;
      if (q !== null && q !== undefined && !q.alive) {
        return q;
      }
    }
    for (const q of world.people) {
      if (!q.alive && (q.father === p.uid || q.mother === p.uid)) {
        return q;
      }
    }
    for (const q of world.people) {
      if (!q.alive) {
        return q;
      }
    }
    return null;
  }

  // `p` finished an action that remembers the dead (`mourns`): emits mourned {person, dead,
  // action}.
  static mourned(world, p, action_id) {
    const dead = FamilySystem.remembered(world, p);
    if (dead !== null && dead !== undefined) {
      world.emit('mourned', { person: p.uid, dead: dead.uid, action: action_id });
    }
  }
}
