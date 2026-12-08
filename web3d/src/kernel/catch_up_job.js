// 照 game/kernel/sim/catch_up_job.gd 逐行翻。
// One replay of an absence (see `Offline.catch_up`), split so a view can run it a slice at a
// time between frames: `run` some steps until it returns true, then `finish` once for the
// summary. Any split gives the same world and summary as the one-shot replay.
import * as gd from './gd.js';
import { Offline } from './offline.js';
import { LetterSystem } from './letter_system.js';

export class CatchUpJob {
  constructor(world, elapsed_seconds) {
    // Set by `World.begin_sync`: `finish` then also puts the sim clock at this real time
    // (plus the clock lead). -1: leave the clock where the replay left it.
    this.snap_unix = -1;

    this._world = null;
    this._elapsed = 0.0;   // float
    this._seconds = 0.0;   // float
    this._zero = true;
    this._done = false;
    this._finished = false;
    this._t0 = 0;
    this._money0 = 0;
    this._letter0 = 0;
    this._held = [];
    this._was_offline = false;

    // ---- _init(world, elapsed_seconds)
    this._world = world;
    this._elapsed = elapsed_seconds;
    if (world.phase !== 'living' || elapsed_seconds <= 0.0) {
      this._done = true;
      return;
    }
    this._zero = false;
    const cap = gd.int(world.pack.cfg('offline_cap_hours')) * 3600;
    this._seconds = gd.minf(elapsed_seconds, cap);
    this._t0 = world.now;
    this._money0 = world.money;
    this._letter0 = world.letter_next;
    this._held = world.drain_events();
    this._was_offline = world.offline;
    world.offline = true;
    world.queue_time(this._seconds);
  }

  // Runs up to `max_steps` more steps (all that are left when negative); true once done.
  run(max_steps) {
    if (!this._done) this._done = this._world.run_steps(max_steps);
    return this._done;
  }

  done() {
    return this._done;
  }

  // How much of the replay has run, 0..1.
  progress() {
    if (this._done || this._seconds <= 0.0) return 1.0;
    return gd.clampf((this._world.now - this._t0) / this._seconds, 0.0, 1.0);
  }

  // Game seconds this replay covers (after the cap).
  seconds() {
    return this._seconds;
  }

  // Ends the replay (running whatever is left) and returns its summary; see `Offline`.
  finish() {
    // GDScript 的 assert：调试版会停下；这里直接抛错。
    if (this._finished) throw new Error('CatchUpJob.finish called twice');
    this._finished = true;
    this.run(-1);
    let summary;
    if (this._zero) {
      summary = Offline.zero_summary(this._world);
    } else {
      this._world.offline = this._was_offline;
      const letters = LetterSystem.trim_new(this._world, this._letter0);
      summary = Offline.summarize(this._world, this._elapsed, this._t0, this._money0, letters, this._held);
    }
    if (this.snap_unix >= 0) this._world.snap_clock(this.snap_unix);
    return summary;
  }
}
