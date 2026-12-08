// 照 game/kernel/sim/economy_system.gd 逐行翻。
// Money and livelihoods: hourly salary, work bonus, progress and levels, and the shop.
// Every coin in or out goes through `spend` / `earn`; `world.money` stays an int and never
// drops below zero. The one exception is salary, which keeps its own emit path because it
// must emit an `income` event even for a 0-coin hourly part.
import * as gd from './gd.js';
import { ShareSystem } from './share_system.js';

export class EconomySystem {
  // Pays each working-age person one of 24 hourly parts of their level's daily income.
  static step(world, dt) {
    if (Math.trunc(world.now / 3600) === Math.trunc((world.now - Math.trunc(dt)) / 3600)) {  // no hour boundary crossed
      return;
    }
    for (const p of world.people) {
      if (!p.alive || p.track === '' || !['adult', 'elder'].includes(p.stage(world.pack))) {
        continue;
      }
      const lvl = EconomySystem._level(world, p);
      if (gd.is_empty(lvl)) {
        continue;
      }
      // `carry` is <= 0: coins paid ahead of schedule, so the 24 parts add up exactly.
      // world.income_carry：int 键（person uid）
      const total = gd.int(lvl['daily_income']) + gd.int(gd.get(world.income_carry, p.uid, 0));
      const pay = gd.maxi(Math.trunc((total + 23) / 24), 0);
      world.income_carry[p.uid] = total - pay * 24;
      world.money += pay;
      world.emit('income', { person: p.uid, amount: pay, source: 'salary' });
      ShareSystem.on_income(world, p.uid, pay);
    }
  }

  // False (and nothing taken) when there is not enough money.
  static spend(world, amount) {
    if (amount < 0 || amount > world.money) {
      return false;
    }
    world.money -= amount;
    return true;
  }

  // `person_uid` (>= 0) names the person the income belongs to and goes into the event as
  // `person`; income from no one in particular (a goal, a sale) has no `person` key.
  static earn(world, amount, source, person_uid = -1) {
    if (amount <= 0) {
      return;
    }
    world.money += amount;
    const e = { amount: amount, source: source };
    if (person_uid >= 0) {
      e['person'] = person_uid;
    }
    world.emit('income', e);
    ShareSystem.on_income(world, person_uid, amount);
  }

  // Called when a `work` action ends with the real minutes it took: coin bonus always (the
  // fraction of a coin is kept in `p.work_carry` for next time), progress only when fit.
  static on_work_finished(world, p, minutes) {
    const lvl = EconomySystem._level(world, p);
    if (gd.is_empty(lvl)) {
      return;
    }
    const owed = gd.float(lvl['work_bonus_per_hour']) * minutes / 60.0 + p.work_carry;
    const bonus = Math.trunc(owed + 1e-9);  // 1e-9: thirty 2/15-coin parts still add up to 4
    p.work_carry = gd.maxf(owed - bonus, 0.0);
    EconomySystem.earn(world, bonus, 'work', p.uid);
    if (!EconomySystem._fit_to_work(world, p)) {
      return;
    }
    EconomySystem.add_progress(world, p, minutes);
  }

  // Adds `minutes` of work (times aptitude) to `p`'s progress and levels them up when due.
  static add_progress(world, p, minutes) {
    const lvl = EconomySystem._level(world, p);
    if (gd.is_empty(lvl)) {
      return;
    }
    p.progress += minutes * p.aptitude;
    const need = gd.int(lvl['progress_to_next']);
    const levels = world.pack.livelihoods[p.track]['levels'];
    if (need > 0 && p.progress >= need && p.level < levels.length - 1) {
      p.level += 1;
      p.progress = 0.0;
      world.emit('level_up', { person: p.uid, track: p.track, level: p.level });
      ShareSystem.on_level_up(world, p);
    }
  }

  static _fit_to_work(world, p) {
    if (p.illness !== '' || p.mood === 'depressed') {
      return false;
    }
    const mins = world.pack.cfg('work_needs_min');
    for (const n of Object.keys(mins)) {
      if (gd.float(gd.get(p.needs, n, 0.0)) < gd.float(mins[n])) {
        return false;
      }
    }
    return true;
  }

  // The person's current level entry, or {} when their track or level is unknown.
  static _level(world, p) {
    const track = gd.get(world.pack.livelihoods, p.track, {});
    const levels = gd.get(track, 'levels', []);
    if (p.level < 0 || p.level >= levels.length) {
      return {};
    }
    return levels[p.level];
  }
}
