// 照 game/kernel/sim/illness_system.gd 逐行翻。
// Random illness, per-step drain while sick, and cures. Events never name the illness:
// the player must recognise it from the symptom action and pick the matching medicine.
import * as gd from './gd.js';
import { AutonomySystem } from './autonomy_system.js';
import { OutingSystem } from './outing_system.js';

const isNull = v => v === null || v === undefined;

export class IllnessSystem {
  static step(world, dt) {
    const pack = world.pack;
    // Per-minute chance scaled to the step (x1.0 at 60 s steps, so those draw exactly as before).
    let chance = gd.float(pack.cfg('illness_daily_chance')) / 1440.0 * (dt / 60.0);
    chance *= world.blessing_illness;
    let floor_v = -1.0;  // read for the first one who is ill (usually nobody)
    for (const p of world.people) {
      if (!p.alive) {
        continue;
      }
      if (p.illness === '') {
        if (p.stage(pack) !== 'baby' && !gd.is_empty(pack.illnesses) && world.rng.chance(chance * (world.offline ? 1.0 : p.ill_factor))) {
          IllnessSystem.infect(world, p, IllnessSystem._pick_illness(world));
        }
        continue;
      }
      const drain = pack.illnesses[p.illness]['drain'];
      for (const nid of Object.keys(drain)) {
        if (gd.has(p.needs, nid)) {
          p.needs[nid] = gd.clampf(gd.float(p.needs[nid]) - gd.absf(gd.float(drain[nid])) * dt / 3600.0, 0.0, 100.0);
        }
      }
      if (world.offline) {
        if (floor_v < 0.0) {
          floor_v = gd.float(pack.cfg('offline_need_floor'));
        }
        for (const nid of Object.keys(drain)) {
          if (gd.has(p.needs, nid)) {
            p.needs[nid] = gd.maxf(gd.float(p.needs[nid]), floor_v);
          }
        }
      }
    }
  }

  static _pick_illness(world) {
    const ids = Object.keys(world.pack.illnesses);
    const weights = ids.map(id => gd.float(world.pack.illnesses[id]['weight']));
    return gd.str(world.rng.weighted_pick(ids, weights));
  }

  // Makes a living, healthy person ill. Does nothing for the dead or the already sick.
  static infect(world, p, illness_id) {
    if (!p.alive || p.illness !== '' || !gd.has(world.pack.illnesses, illness_id)) {
      return;
    }
    p.illness = illness_id;
    world.emit('fell_ill', { person: p.uid });
  }

  // Makes `p` healthy. An action that only the sick may do (`requires` an illness or
  // `sick: true`) is cancelled, so the cured do not stay in the sick bed.
  static cure(world, p) {
    if (p.illness === '') {
      return;
    }
    p.illness = '';
    if (!gd.is_empty(p.current)) {
      const req = world.pack.actions[p.current['action']]['requires'];
      if (gd.has(req, 'illness') || gd.bool(gd.get(req, 'sick', false))) {
        AutonomySystem.cancel(world, p);
      }
    }
    world.stats['cured'] = gd.int(world.stats['cured']) + 1;
    world.emit('cured', { person: p.uid });
  }

  // If `p` is alive, sick and idle, starts the symptom action of their illness.
  static show_symptom(world, p) {
    if (!p.alive || p.illness === '' || !gd.is_empty(p.current)) {
      return;
    }
    AutonomySystem.start(world, p, gd.str(world.pack.illnesses[p.illness]['symptom_action']), -1);
  }

  // The items that cure `p`'s illness, in pack order ([] for the healthy, the dead and anyone
  // away). The view asks this to mark the fitting medicine: it never reads the illness itself.
  static remedies(world, p) {
    const out = [];
    if (isNull(p) || !p.alive || p.illness === '' || OutingSystem.away(world, p)) {
      return out;
    }
    for (const id of Object.keys(world.pack.items)) {
      if (gd.str(gd.get(world.pack.items[id], 'cures', '')) === p.illness) {
        out.push(gd.str(id));
      }
    }
    return out;
  }

  // What someone who knows medicine says about illness `id` (its `diagnosis`; "" for none).
  static diagnosis(pack, id) {
    return gd.str(gd.get(gd.get(pack.illnesses, id, {}), 'diagnosis', ''));
  }

  // True for an action that treats a sick member of the family (`treats`).
  static treats(a) {
    return gd.bool(gd.get(a, 'treats', false));
  }

  // Whether `q` can be treated now by `healer`: alive, ill, at home, not the healer, and not
  // already being treated by someone else.
  static treatable(world, q, healer) {
    return !isNull(q) && q !== healer && q.alive && q.illness !== '' && !OutingSystem.away(world, q)
      && !AutonomySystem.target_claimed(world, q.uid, AutonomySystem.TARGET_PATIENT, healer);
  }

  // The sick person `healer` would treat: of those `treatable`, the one with the lowest vital
  // need (the first such on a tie); -1 for none.
  static patient_for(world, healer) {
    const vital = gd.str(world.pack.cfg('vital_need'));
    let best = -1;
    let low = Infinity;
    for (const q of world.people) {
      if (q.illness === '' || !IllnessSystem.treatable(world, q, healer)) {
        continue;
      }
      const v = gd.float(gd.get(q.needs, vital, 100.0));
      if (v < low) {
        low = v;
        best = q.uid;
      }
    }
    return best;
  }

  // A treating action finished: the patient is told what ails them (`diagnosed`) and is cured.
  static treated(world, healer, uid) {
    const q = world.person(uid);
    if (isNull(q) || !q.alive || q.illness === '') {
      return;
    }
    world.emit('diagnosed', { person: q.uid, by: healer.uid, line: IllnessSystem.diagnosis(world.pack, q.illness) });
    IllnessSystem.cure(world, q);
    world.emit('treated', { person: q.uid, by: healer.uid });
  }
}
