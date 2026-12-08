// 照 game/kernel/sim/mood_system.gd 逐行翻。
// Low mood that sets in when the praise need stays low (sad -> depressed and back). Draws no
// randomness. Off when `mood_low_below` is 0 or the pack has no praise need.
import * as gd from './gd.js';

export class MoodSystem {
  // The player paid attention to `p` (praise, something used on them, a wish granted).
  static cared(world, p) {
    if (p !== null && p !== undefined) {
      p.cared_at = world.now;
      p.mood_cap = 100.0;
    }
  }

  // Sets `p.mood_cap` to the ceiling at the start of the current game minute.
  static refresh_cap(world, p) {
    p.mood_cap = MoodSystem.ceiling_at(world, p, world.now - gd.posmod(world.now, 60));
  }

  // The highest the praise need may rise through `p`'s own actions now.
  static ceiling(world, p) {
    return MoodSystem.ceiling_at(world, p, world.now);
  }

  static ceiling_at(world, p, t) {
    const hours = gd.float(world.pack.cfg('mood_care_hours'));
    if (hours <= 0.0 || p.cared_at <= 0) {
      return 100.0;
    }
    const over = (t - p.cared_at) / 3600.0 - hours;
    if (over <= 0.0) {
      return 100.0;
    }
    return gd.maxf(100.0 - over * gd.float(world.pack.cfg('mood_neglect_per_hour')), gd.float(world.pack.cfg('mood_neglect_floor')));
  }

  static enabled(pack) {
    return gd.float(pack.cfg('mood_low_below')) > 0.0 && gd.str(pack.cfg('praise_need')) !== '';
  }

  // Runs once per game minute (on the step that starts one), counting a whole minute.
  static step(world, dt) {
    if (world.now % 60 >= Math.trunc(dt)) {
      return;
    }
    const pack = world.pack;
    if (!MoodSystem.enabled(pack)) {
      return;
    }
    dt = gd.maxf(dt, 60.0);
    const need = gd.str(pack.cfg('praise_need'));
    const low = gd.float(pack.cfg('mood_low_below'));
    const high = gd.float(pack.cfg('mood_recover_above'));
    const sad_after = Math.trunc(gd.float(pack.cfg('mood_sad_after_hours')) * 3600.0);
    const deep_after = Math.trunc(gd.float(pack.cfg('mood_depressed_after_hours')) * 3600.0);
    const recover = Math.trunc(gd.float(pack.cfg('mood_recover_hours')) * 3600.0);
    const sad_recover = Math.trunc(gd.float(pack.cfg('mood_sad_recover_hours')) * 3600.0);
    const drain = pack.cfg('mood_depressed_drain');
    const floor_v = gd.float(pack.cfg('offline_need_floor'));
    for (const p of world.people) {
      if (!p.alive || !gd.has(p.needs, need) || p.age < pack.baby_until()) {
        continue;  // babies cry, they do not sink into low moods
      }
      if (p.cared_at <= 0) {
        p.cared_at = world.now;
      }
      MoodSystem.refresh_cap(world, p);
      const v = gd.float(p.needs[need]);
      if (v < low) {
        p.mood_ok_s = 0;
        if (!world.offline) {
          p.mood_low_s += Math.trunc(dt);
        }
      } else if (v >= high) {
        p.mood_low_s = 0;
        if (p.mood !== '') {
          p.mood_ok_s += Math.trunc(dt);
        }
      }
      switch (p.mood) {
        case '':
          if (p.mood_low_s >= sad_after) {
            MoodSystem._change(world, p, 'sad');
          }
          break;
        case 'sad':
          if (p.mood_low_s >= deep_after) {
            MoodSystem._change(world, p, 'depressed');
          } else if (p.mood_ok_s >= sad_recover) {
            MoodSystem._change(world, p, '');
          }
          break;
        case 'depressed':
          if (p.mood_ok_s >= recover) {
            MoodSystem._change(world, p, 'sad');
          } else {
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
          break;
      }
    }
  }

  static _change(world, p, mood) {
    const was = p.mood;
    p.mood = mood;
    p.mood_ok_s = 0;
    if (mood === '') {
      p.mood_low_s = 0;
    }
    world.emit('mood_changed', { person: p.uid, mood: mood, was: was });
  }
}
