// 照 game/kernel/sim/offline.gd 逐行翻。
// Replays the time the player was away and sums it up as a "while you were away" summary.
import * as gd from './gd.js';
import { CatchUpJob } from './catch_up_job.js';

export class Offline {
  // Simulates up to `offline_cap_hours` of `elapsed_seconds` with the offline floor on.
  static catch_up(world, elapsed_seconds) {
    const job = new CatchUpJob(world, elapsed_seconds);
    job.run(-1);
    return job.finish();
  }

  // The summary of a finished replay; requeues `held` and drains everything the replay produced.
  static summarize(world, elapsed_seconds, t0, money0, letters, held) {
    const summary = Offline._empty();
    const cap = gd.int(world.pack.cfg('offline_cap_hours')) * 3600;
    summary['letters'] = letters;
    const events = world.drain_events();
    world.requeue_events(held);
    summary['capped'] = elapsed_seconds > cap;
    summary['game_over'] = world.phase === 'over';
    summary['simulated_seconds'] = world.now - t0;
    summary['years_passed'] = (world.now - t0) / (gd.float(world.pack.cfg('hours_per_year')) * 3600.0);   // float
    summary['money_delta'] = world.money - money0;
    const get_or_add = (k, def) => { if (!gd.has(summary, k)) summary[k] = def; return summary[k]; };
    for (const e of events) {
      switch (e.type) {
        case 'person_died': summary['deaths'].push({ person: e.person, cause: e.cause }); break;
        case 'fell_ill': summary['illnesses'].push(e.person); break;
        case 'level_up': summary['level_ups'].push({ person: e.person, level: e.level }); break;
        case 'proposal_expired': summary['proposals_expired'] += 1; break;
        case 'goal_done': summary['goals_done'].push(e.goal); break;
        case 'fragment_found': summary['fragments'].push({ story: e.story, fragment: e.fragment }); break;
        case 'story_done': summary['stories_done'].push(e.story); break;
        case 'born': summary['births'].push(e.person); break;
        case 'relative_arrived': summary['relatives'].push(e.person); break;
        case 'pet_died': summary['pets_died'].push({ pet: e.pet, cause: e.cause }); break;
        case 'pet_fell_ill': summary['pets_ill'].push(e.pet); break;
        case 'pet_came_back': summary['pets_back'].push(e.pet); break;
        case 'pet_cured': summary['pets_cured'].push(e.pet); break;
        // Optional keys, only when it happened (a pack without livestock keeps the summary it had).
        case 'pet_young':
          if (gd.int(e.count) > 0) get_or_add('pets_young', []).push({ pet: e.pet, kind: e.kind, count: e.count });
          break;
        case 'pet_grew': get_or_add('pets_grew', []).push({ pet: e.pet, kind: e.kind }); break;
        case 'festival_started': summary['festivals'].push(e.festival); break;
        case 'outing_back': summary['outings'].push({ person: e.person, action: e.action, item: e.item, text: e.text }); break;
        case 'lottery_drawn': summary['lottery'].push({ ticket: e.ticket, amount: e.amount }); break;
      }
    }
    summary['proposals_waiting'] = world.proposals.length;
    summary['messes_now'] = world.messes.length;
    return summary;
  }

  // The summary of an absence in which nothing was simulated (still reports what is waiting).
  static zero_summary(world) {
    const summary = Offline._empty();
    summary['proposals_waiting'] = world.proposals.length;
    summary['messes_now'] = world.messes.length;
    return summary;
  }

  // years_passed 是 float。
  static _empty() {
    return {
      simulated_seconds: 0, capped: false, years_passed: 0.0, money_delta: 0,
      deaths: [], illnesses: [], level_ups: [], proposals_expired: 0,
      proposals_waiting: 0, goals_done: [], messes_now: 0, game_over: false,
      fragments: [], stories_done: [], births: [], relatives: [],
      pets_died: [], pets_ill: [], pets_back: [], pets_cured: [], festivals: [], outings: [],
      letters: [], lottery: [],
    };
  }
}
