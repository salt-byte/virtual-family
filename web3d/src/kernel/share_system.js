// 照 game/kernel/sim/share_system.gd 逐行翻。
// People who earn turn to the screen and tell the player: the same pause and wave as a
// granted wish (`Person.thanks_until`), with what they are sharing in `Person.share` for
// the view's words. Off while the pack's `share` is empty. Keys:
// - `every`: coins. Each person keeps a tally of what they earned today (local day); each
//   time it passes another multiple of `every`, they share the day's total.
// - `gap_min`: real minutes at least between two shares of money by the same person.
// - `level`: true to share every new level of their livelihood (not held back by the gap).
// - `money_text` / `level_text`: the words, with {n} (today's coins) and {level} (the
//   level's name).
// Nobody turns to share in their sleep (a `slow` action), while already waving, or while
// the player is away (what comes in then is counted as told). Draws no randomness.
import * as gd from './gd.js';
import { WishSystem } from './wish_system.js';

// Godot 的 String.format(dict)：按字典顺序把每个 "{键}" 换成 str(值)。
function _gd_string_format(s, values) {
  for (const k of Object.keys(values)) {
    s = s.split('{' + k + '}').join(gd.str(values[k]));
  }
  return s;
}

export class ShareSystem {
  static cfg(pack) {
    const c = pack.cfg('share');
    return gd.isDict(c) ? c : {};
  }

  static enabled(pack) {
    return !gd.is_empty(ShareSystem.cfg(pack));
  }

  // `amount` coins came in for the person with uid `uid` (salary, work, a sale).
  static on_income(world, uid, amount) {
    if (amount <= 0 || uid < 0 || !ShareSystem.enabled(world.pack)) {
      return;
    }
    const p = world.person(uid);
    if (p === null || p === undefined || !p.alive) {
      return;
    }
    const day = Math.floor((world.now + world.utc_offset) / 86400.0);
    if (p.earned_day !== day) {
      p.earned_day = day;
      p.earned = 0;
      p.earned_told = 0;
    }
    p.earned += amount;
    if (world.offline) {
      p.earned_told = p.earned;
      return;
    }
    const c = ShareSystem.cfg(world.pack);
    const every = gd.maxi(gd.int(gd.get(c, 'every', 0)), 1);
    if (Math.trunc(p.earned / every) <= Math.trunc(p.earned_told / every)) {
      return;
    }
    const gap = Math.trunc(gd.float(gd.get(c, 'gap_min', 0)) * 60.0);
    if (p.shared_at > 0 && world.now - p.shared_at < gap) {
      return;
    }
    if (ShareSystem._start(world, p, { kind: 'money', n: p.earned, level: p.level })) {
      p.earned_told = p.earned;
    }
  }

  // `p` just rose a level in their livelihood.
  static on_level_up(world, p) {
    if (world.offline || !ShareSystem.enabled(world.pack) || !gd.bool(gd.get(ShareSystem.cfg(world.pack), 'level', false))) {
      return;
    }
    ShareSystem._start(world, p, { kind: 'level', n: 0, level: p.level });
  }

  // Turns `p` to the screen with `share`; false when they cannot now.
  static _start(world, p, share) {
    if (p.thanking(world.now)) {
      return false;
    }
    if (!gd.is_empty(p.current) && gd.bool(gd.get(world.pack.actions[p.current['action']], 'slow', false))) {
      return false;
    }
    p.thanks_until = world.now + WishSystem.thanks_seconds(world);
    p.share = share;
    p.shared_at = world.now;
    world.emit('shared', { person: p.uid, kind: share['kind'], n: share['n'], level: share['level'] });
    return true;
  }

  // What `p` is telling the player right now ("" when they are not sharing).
  static text(world, p) {
    if (gd.is_empty(p.share) || !p.thanking(world.now)) {
      return '';
    }
    return ShareSystem.format(world, p, p.share);
  }

  // The pack's words for `share` ({kind, n, level}, as in `Person.share` or the "shared"
  // event) told by `p`.
  static format(world, p, share) {
    const c = ShareSystem.cfg(world.pack);
    const kind = gd.str(gd.get(share, 'kind', ''));
    let level_name = '';
    const levels = gd.get(gd.get(world.pack.livelihoods, p.track, {}), 'levels', []);
    const lv = gd.int(gd.get(share, 'level', 0));
    if (lv >= 0 && lv < levels.length) {
      level_name = gd.str(gd.get(levels[lv], 'name', ''));
    }
    return _gd_string_format(gd.str(gd.get(c, kind + '_text', '')), { n: gd.int(gd.get(share, 'n', 0)), level: level_name });
  }
}
