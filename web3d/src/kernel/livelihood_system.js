// 照 game/kernel/sim/livelihood_system.gd 逐行翻。
// Which livelihood a person follows. A pack with several livelihoods lets each one say what
// it suits (`affinity`: action ids and/or action tags). Grown-ups who arrive get the one
// their liked tags point to; children get none, count what they do, and at coming of age
// take up the one that best fits what they did most. With a single livelihood nothing here
// draws randomness or changes anyone's track. Command: change_track.
import * as gd from './gd.js';
import { Commands } from './commands.js';
import { AutonomySystem } from './autonomy_system.js';

export class LivelihoodSystem {
  // True when the pack offers a choice of livelihoods.
  static has_choice(pack) {
    return gd.size(pack.livelihoods) > 1;
  }

  // livelihood id -> {action id: how many of its affinity entries that action matches}
  // (an entry matches an action by id or by one of the action's tags). Built once per pack.
  static _affinity_table(pack) {
    if (gd.size(pack.affinity_table) === gd.size(pack.livelihoods)) {
      return pack.affinity_table;
    }
    const out = {};
    for (const lid of Object.keys(pack.livelihoods)) {
      const aff = gd.get(pack.livelihoods[lid], 'affinity', []);
      const per = {};
      if (Array.isArray(aff)) {
        for (const aid of Object.keys(pack.actions)) {
          const tags = gd.get(pack.actions[aid], 'tags', []);
          let n = 0;
          for (const entry of aff) {
            if (gd.str(entry) === gd.str(aid) || gd.has(tags, entry)) {
              n += 1;
            }
          }
          if (n > 0) {
            per[gd.str(aid)] = n;
          }
        }
      }
      out[lid] = per;
    }
    pack.affinity_table = out;
    return out;
  }

  // The livelihood ids with the highest score, in pack order.
  static _best(scores) {
    let best = [];
    let top = -Infinity;
    for (const lid of Object.keys(scores)) {
      const s = gd.float(scores[lid]);
      if (s > top) {
        top = s;
        best = [lid];
      } else if (s === top) {
        best.push(lid);
      }
    }
    return best;
  }

  // Livelihoods that best fit a childhood tally (action id -> count), in pack order.
  static best_for_childhood(pack, tally) {
    const table = LivelihoodSystem._affinity_table(pack);
    const scores = {};
    for (const lid of Object.keys(pack.livelihoods)) {
      const per = table[lid];
      let s = 0.0;
      for (const aid of Object.keys(tally)) {
        s += gd.float(gd.get(per, aid, 0)) * gd.float(tally[aid]);
      }
      scores[lid] = s;
    }
    return LivelihoodSystem._best(scores);
  }

  // Livelihoods that best fit a person's tags: each affinity entry among `likes` counts one
  // up, each among `dislikes` one down. In pack order.
  static best_for_likes(pack, likes, dislikes) {
    const scores = {};
    for (const lid of Object.keys(pack.livelihoods)) {
      let s = 0;
      const aff = gd.get(pack.livelihoods[lid], 'affinity', []);
      if (Array.isArray(aff)) {
        for (const entry of aff) {
          if (gd.has(likes, entry)) {
            s += 1;
          }
          if (gd.has(dislikes, entry)) {
            s -= 1;
          }
        }
      }
      scores[lid] = s;
    }
    return LivelihoodSystem._best(scores);
  }

  // One of `options`; draws randomness only when there is more than one.
  static _pick(world, options) {
    if (options.length === 1) {
      return gd.str(options[0]);
    }
    return gd.str(world.rng.pick(options));
  }

  // The track for a grown-up who arrives with these tags (pack with a choice only).
  static track_for_likes(world, likes, dislikes) {
    return LivelihoodSystem._pick(world, LivelihoodSystem.best_for_likes(world.pack, likes, dislikes));
  }

  // Counts a finished action toward a child's tally (pack with a choice only).
  static on_finished(world, p, action_id) {
    if (!LivelihoodSystem.has_choice(world.pack) || p.stage(world.pack) !== 'child') {
      return;
    }
    p.childhood[action_id] = gd.int(gd.get(p.childhood, action_id, 0)) + 1;
  }

  // A person just became an adult: with a choice of livelihoods, take up the best fit for
  // their childhood, from the bottom level.
  static come_of_age(world, p) {
    if (!LivelihoodSystem.has_choice(world.pack)) {
      return;
    }
    p.track = LivelihoodSystem._pick(world, LivelihoodSystem.best_for_childhood(world.pack, p.childhood));
    p.level = 0;
    p.progress = 0.0;
    p.work_carry = 0.0;
    world.emit('took_up', { person: p.uid, track: p.track });
  }

  // The age (years) at which the "adult" stage starts; -1 when the pack has none.
  static adult_age(pack) {
    const stages = pack.cfg('stages');
    if (!Array.isArray(stages)) {
      return -1.0;
    }
    if (stages === pack.adult_age_src && stages.length === pack.adult_age_n) {
      return pack.adult_age;
    }
    pack.adult_age_src = stages;
    pack.adult_age_n = stages.length;
    pack.adult_age = LivelihoodSystem._adult_age(stages);
    return pack.adult_age;
  }

  static _adult_age(stages) {
    for (const s of stages) {
      if (gd.str(gd.get(s, 'id', '')) === 'adult') {
        return gd.float(s['from']);
      }
    }
    return -1.0;
  }

  // Player command {person, track}: an adult or elder starts over in another livelihood.
  static change_track(world, cmd) {
    const p = world.person(gd.int(gd.get(cmd, 'person', -1)));
    if (p === null || p === undefined) {
      return Commands.fail('no_person');
    }
    if (!p.alive) {
      return Commands.fail('dead');
    }
    if (!['adult', 'elder'].includes(p.stage(world.pack))) {
      return Commands.fail('stage');
    }
    const track = gd.str(gd.get(cmd, 'track', ''));
    if (!gd.has(world.pack.livelihoods, track)) {
      return Commands.fail('no_track');
    }
    if (track === p.track) {
      return Commands.fail('same_track');
    }
    if (!gd.is_empty(p.current) && !gd.is_empty(world.pack.actions[p.current['action']]['work'])) {
      AutonomySystem.cancel(world, p);
    }
    p.track = track;
    p.level = 0;
    p.progress = 0.0;
    p.work_carry = 0.0;
    world.emit('changed_track', { person: p.uid, track: track });
    return Commands.success();
  }
}
