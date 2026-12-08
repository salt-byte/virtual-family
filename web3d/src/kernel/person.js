// 照 game/kernel/sim/person.gd 逐行翻。
// One member of the household. Plain data plus a few read helpers; the systems mutate it.
import * as gd from './gd.js';

export class Person {
  constructor() {
    this.uid = 0;
    this.given = '';
    this.family = '';
    this.gender = '';
    this.age = 0.0;          // float
    this.lifespan = 70.0;    // float
    this.alive = true;
    // need id -> 0..100（值是 float）
    this.needs = {};
    this.likes = [];
    this.dislikes = [];
    // action id -> weight (a missing action counts as 1.0)（值是 float）
    this.habits = {};
    // `now` of the last few times this person was praised
    this.praise_times = [];
    this.track = '';
    this.level = 0;
    this.progress = 0.0;     // float
    this.aptitude = 1.0;     // float
    // Fraction of a coin of work bonus earned but not yet paid (0 <= work_carry < 1).
    this.work_carry = 0.0;   // float
    // illness id; "" means healthy
    this.illness = '';
    // Empty when idle; otherwise {action, object_uid, target_uid, remaining_s} and, for an
    // action that names the rooms it happens in, `room` (the one picked when it started).
    this.current = {};
    this.last_action = '';
    this.last_action_t = 0;
    // The last few finished action ids, most recent first (at most the pack's `repeat_memory`).
    this.recent_actions = [];
    // While a child, in a pack with several livelihoods: action id -> times finished.
    this.childhood = {};
    // The wish this person has right now: {} for none, else {id, expires_at}.
    this.wish = {};
    this.wish_last = '';
    this.thanks_until = 0;
    // The ask this person is making of the player ({} for none, else {id, phase, until}),
    // `now` when the last one ended (0: never), and ask id -> `now` until which it does not come again.
    this.ask = {};
    this.ask_last_t = 0;
    this.ask_again = {};
    // Low mood: "" (none), "sad", or "depressed" (see `MoodSystem`).
    this.mood = '';
    this.mood_low_s = 0;
    this.mood_ok_s = 0;
    this.cared_at = 0;
    // Not saved: `MoodSystem.ceiling` as of the start of the current game minute. Rebuilt on load.
    this.mood_cap = 100.0;   // float
    // Not saved: the likes / dislikes part of `AutonomySystem._flags`' cache key, and the lists.
    this._key = '';
    this._key_likes = null;
    this._key_dislikes = null;
    this.generation = 0;
    // uid of the person they married (0: never married); kept after that person dies.
    this.spouse = 0;
    this.mother = 0;
    this.father = 0;
    this.pregnant_until = 0;
    this.pregnant_by = 0;
    // Sharing earnings with the player (see `ShareSystem`).
    this.earned_day = -1;
    this.earned = 0;
    this.earned_told = 0;
    this.shared_at = 0;
    this.share = {};
    // Not saved: the factor on the chance of falling ill from low needs; 1 until then.
    this.ill_factor = 1.0;   // float
    // Which of the pack's looks they wear (`LookSystem`).
    this.look = '';
  }

  // Status bar: need id -> the label word that applies to the current value.
  status(pack) {
    const out = {};
    for (const nid of Object.keys(pack.needs)) {
      const labels = gd.get(pack.needs[nid], 'labels', []);
      if (gd.is_empty(labels)) continue;
      const v = gd.float(gd.get(this.needs, nid, 0.0));
      let text = gd.str(labels[labels.length - 1]['text']);
      for (const l of labels) {
        if (v < gd.float(l['below'])) {
          text = gd.str(l['text']);
          break;
        }
      }
      out[nid] = text;
    }
    return out;
  }

  // True while carrying a child (see `BirthSystem`).
  pregnant() {
    return this.pregnant_until > 0;
  }

  // True while thanking the player (see `thanks_until`).
  thanking(now) {
    return this.thanks_until > now;
  }

  // Life stage id, from the pack's `stages` thresholds (years).
  stage(pack) {
    return pack.stage_of(this.age);
  }

  // 浮点字段：age, lifespan, needs 的值, habits 的值, progress, aptitude, work_carry。
  to_dict() {
    const d = {
      uid: this.uid, given: this.given, family: this.family, gender: this.gender, age: this.age,
      lifespan: this.lifespan, alive: this.alive, needs: gd.duplicate(this.needs, true),
      likes: gd.duplicate(this.likes, true), dislikes: gd.duplicate(this.dislikes, true),
      habits: gd.duplicate(this.habits, true), praise_times: gd.duplicate(this.praise_times, true),
      track: this.track, level: this.level, progress: this.progress, aptitude: this.aptitude, work_carry: this.work_carry,
      illness: this.illness, current: gd.duplicate(this.current, true),
      last_action: this.last_action, last_action_t: this.last_action_t,
      recent_actions: gd.duplicate(this.recent_actions), childhood: gd.duplicate(this.childhood),
      wish: gd.duplicate(this.wish, true), wish_last: this.wish_last, thanks_until: this.thanks_until,
      mood: this.mood, mood_low_s: this.mood_low_s, mood_ok_s: this.mood_ok_s, generation: this.generation, cared_at: this.cared_at,
      spouse: this.spouse, mother: this.mother, father: this.father,
      pregnant_until: this.pregnant_until, pregnant_by: this.pregnant_by,
    };
    if (this.look !== '') d['look'] = this.look;
    // Optional, written only once this person has earned something to share.
    if (this.earned_day >= 0) {
      d['earned'] = { day: this.earned_day, n: this.earned, told: this.earned_told, shared_at: this.shared_at };
    }
    if (!gd.is_empty(this.share)) d['share'] = gd.duplicate(this.share, true);
    // Optional, written only once this person has asked something of the player.
    if (!gd.is_empty(this.ask)) d['ask'] = gd.duplicate(this.ask, true);
    if (this.ask_last_t !== 0) d['ask_last_t'] = this.ask_last_t;
    if (!gd.is_empty(this.ask_again)) d['ask_again'] = gd.duplicate(this.ask_again);
    return d;
  }

  // Rebuilds a Person; tolerates JSON round trips where every number is a float.
  static from_dict(d) {
    const p = new Person();
    p.uid = gd.int(gd.get(d, 'uid', 0));
    p.given = gd.str(gd.get(d, 'given', ''));
    p.family = gd.str(gd.get(d, 'family', ''));
    p.gender = gd.str(gd.get(d, 'gender', ''));
    p.age = gd.float(gd.get(d, 'age', 0.0));
    p.lifespan = gd.float(gd.get(d, 'lifespan', 70.0));
    p.alive = gd.bool(gd.get(d, 'alive', true));
    const n = gd.get(d, 'needs', {});
    for (const k of Object.keys(n)) p.needs[k] = gd.float(n[k]);
    p.likes = gd.duplicate(gd.get(d, 'likes', []), true);
    p.dislikes = gd.duplicate(gd.get(d, 'dislikes', []), true);
    const h = gd.get(d, 'habits', {});
    for (const k of Object.keys(h)) p.habits[k] = gd.float(h[k]);
    for (const t of gd.get(d, 'praise_times', [])) p.praise_times.push(gd.int(t));
    p.track = gd.str(gd.get(d, 'track', ''));
    p.level = gd.int(gd.get(d, 'level', 0));
    p.progress = gd.float(gd.get(d, 'progress', 0.0));
    p.aptitude = gd.float(gd.get(d, 'aptitude', 1.0));
    p.work_carry = gd.float(gd.get(d, 'work_carry', 0.0));  // absent in saves from before it existed
    p.illness = gd.str(gd.get(d, 'illness', ''));
    const c = gd.get(d, 'current', {});
    if (!gd.is_empty(c)) {
      p.current = gd.duplicate(c, true);
      for (const k of ['object_uid', 'target_uid']) {
        if (gd.has(p.current, k)) p.current[k] = gd.int(p.current[k]);
      }
      if (gd.has(p.current, 'remaining_s')) p.current['remaining_s'] = gd.int(p.current['remaining_s']);
    }
    p.last_action = gd.str(gd.get(d, 'last_action', ''));
    p.last_action_t = gd.int(gd.get(d, 'last_action_t', 0));
    if (gd.has(d, 'recent_actions')) {
      for (const id of d['recent_actions']) p.recent_actions.push(gd.str(id));
    } else if (p.last_action !== '') {  // saves from before it existed: the last action is all we know
      p.recent_actions.push(p.last_action);
    }
    const ch = gd.get(d, 'childhood', {});  // absent in saves from before it existed
    for (const k of Object.keys(ch)) p.childhood[gd.str(k)] = gd.int(ch[k]);
    // The rest are absent in saves from before wishes, moods and generations existed.
    const wd = gd.get(d, 'wish', {});
    if (!gd.is_empty(wd)) {
      p.wish = { id: gd.str(gd.get(wd, 'id', '')), expires_at: gd.int(gd.get(wd, 'expires_at', 0)) };
    }
    p.wish_last = gd.str(gd.get(d, 'wish_last', ''));
    p.thanks_until = gd.int(gd.get(d, 'thanks_until', 0));
    p.mood = gd.str(gd.get(d, 'mood', ''));
    p.mood_low_s = gd.int(gd.get(d, 'mood_low_s', 0));
    p.mood_ok_s = gd.int(gd.get(d, 'mood_ok_s', 0));
    p.generation = gd.int(gd.get(d, 'generation', 0));
    p.cared_at = gd.int(gd.get(d, 'cared_at', 0));
    // Absent in saves from before births existed.
    p.spouse = gd.int(gd.get(d, 'spouse', 0));
    p.mother = gd.int(gd.get(d, 'mother', 0));
    p.father = gd.int(gd.get(d, 'father', 0));
    p.pregnant_until = gd.int(gd.get(d, 'pregnant_until', 0));
    p.pregnant_by = gd.int(gd.get(d, 'pregnant_by', 0));
    // Absent in saves from before sharing existed.
    const ed = gd.get(d, 'earned', {});
    if (!gd.is_empty(ed)) {
      p.earned_day = gd.int(gd.get(ed, 'day', -1));
      p.earned = gd.int(gd.get(ed, 'n', 0));
      p.earned_told = gd.int(gd.get(ed, 'told', 0));
      p.shared_at = gd.int(gd.get(ed, 'shared_at', 0));
    }
    const sd = gd.get(d, 'share', {});
    if (!gd.is_empty(sd)) {
      p.share = { kind: gd.str(gd.get(sd, 'kind', '')), n: gd.int(gd.get(sd, 'n', 0)), level: gd.int(gd.get(sd, 'level', 0)) };
    }
    p.look = gd.str(gd.get(d, 'look', ''));
    // Absent in saves from before asks existed.
    const ad = gd.get(d, 'ask', {});
    if (!gd.is_empty(ad)) {
      p.ask = { id: gd.str(gd.get(ad, 'id', '')), phase: gd.str(gd.get(ad, 'phase', 'self')), until: gd.int(gd.get(ad, 'until', 0)) };
    }
    p.ask_last_t = gd.int(gd.get(d, 'ask_last_t', 0));
    const ag = gd.get(d, 'ask_again', {});
    for (const k of Object.keys(ag)) p.ask_again[gd.str(k)] = gd.int(ag[k]);
    return p;
  }
}
