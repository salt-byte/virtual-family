// 照 game/kernel/sim/pet.gd 逐行翻。
// One animal of the household (a pack's optional pets.json names the kinds; see `PetSystem`).
// Plain data plus a few read helpers; the systems mutate it.
import * as gd from './gd.js';
import { PetSystem } from './pet_system.js';

export class Pet {
  constructor() {
    this.uid = 0;
    // The pets.json kind id.
    this.kind = '';
    this.given = '';
    this.age = 0.0;          // float
    this.lifespan = 10.0;    // float
    // False once it has died (or never came back); it stays in the list for the family record.
    this.alive = true;
    // "home" or "away" (ran off; it may come back).
    this.state = 'home';
    // pet need id -> 0..100（值是 float）
    this.needs = {};
    this.sick = false;
    // Empty when idle; otherwise {action, remaining_s} and `room` or `object_uid`, and `follow`.
    this.current = {};
    this.last_action = '';
    // Action id -> `now` it last finished (`every_hours`).
    this.done_at = {};
    // The wish it shows right now: {} for none, else {id, expires_at}.
    this.wish = {};
    this.wish_last = '';
    // Not saved (rebuilt on load): uid of the person looking after it now, or -1.
    this.held_by = -1;
    // `now` until which it shows its joy at a wish come true (0: not).
    this.thanks_until = 0;
    // Seconds its food need and its fondness have stayed at or below the pack's run line.
    this.hungry_s = 0;
    this.lonely_s = 0;
    // `now` it ran off (0 while at home).
    this.away_since = 0;
    // "bought" or "stray": how it came to the house; `came_at` when.
    this.how = '';
    this.came_at = 0;
    // For a pet that is gone: why ("old_age", "illness", "lost") and when.
    this.cause = '';
    this.died_at = 0;
    // Livestock (see `LivestockSystem`): how heavy it is, and `now` when the young it carries come.
    this.weight = 0.0;       // float
    this.young_at = 0;
  }

  // True while it is at home and alive.
  home() {
    return this.alive && this.state === 'home';
  }

  // Status words: need id -> the label that applies (the needs of `pets.needs` with labels).
  status(pack) {
    const out = {};
    for (const n of PetSystem.need_list(pack)) {
      const labels = gd.get(n, 'labels', []);
      const nid = gd.str(gd.get(n, 'id', ''));
      if (gd.is_empty(labels) || !gd.has(this.needs, nid)) continue;
      const v = gd.float(this.needs[nid]);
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

  // 浮点字段：age, lifespan, needs 的值, weight。
  to_dict() {
    return {
      uid: this.uid, kind: this.kind, given: this.given, age: this.age, lifespan: this.lifespan, alive: this.alive,
      state: this.state, needs: gd.duplicate(this.needs, true), sick: this.sick, current: gd.duplicate(this.current, true),
      last_action: this.last_action, done_at: gd.duplicate(this.done_at), wish: gd.duplicate(this.wish, true), wish_last: this.wish_last,
      thanks_until: this.thanks_until, hungry_s: this.hungry_s, lonely_s: this.lonely_s,
      away_since: this.away_since, how: this.how, came_at: this.came_at, cause: this.cause, died_at: this.died_at,
      weight: this.weight, young_at: this.young_at,
    };
  }

  // Rebuilds a Pet; tolerates JSON round trips where every number is a float.
  static from_dict(d) {
    const p = new Pet();
    p.uid = gd.int(gd.get(d, 'uid', 0));
    p.kind = gd.str(gd.get(d, 'kind', ''));
    p.given = gd.str(gd.get(d, 'given', ''));
    p.age = gd.float(gd.get(d, 'age', 0.0));
    p.lifespan = gd.float(gd.get(d, 'lifespan', 10.0));
    p.alive = gd.bool(gd.get(d, 'alive', true));
    p.state = gd.str(gd.get(d, 'state', 'home'));
    const n = gd.get(d, 'needs', {});
    for (const k of Object.keys(n)) p.needs[gd.str(k)] = gd.float(n[k]);
    p.sick = gd.bool(gd.get(d, 'sick', false));
    const c = gd.get(d, 'current', {});
    if (!gd.is_empty(c)) {
      p.current = gd.duplicate(c, true);
      for (const k of ['remaining_s', 'object_uid', 'follow', 'mess']) {
        if (gd.has(p.current, k)) p.current[k] = gd.int(p.current[k]);
      }
    }
    p.last_action = gd.str(gd.get(d, 'last_action', ''));
    const da = gd.get(d, 'done_at', {});
    for (const k of Object.keys(da)) p.done_at[gd.str(k)] = gd.int(da[k]);
    const wd = gd.get(d, 'wish', {});
    if (!gd.is_empty(wd)) {
      p.wish = { id: gd.str(gd.get(wd, 'id', '')), expires_at: gd.int(gd.get(wd, 'expires_at', 0)) };
    }
    p.wish_last = gd.str(gd.get(d, 'wish_last', ''));
    p.thanks_until = gd.int(gd.get(d, 'thanks_until', 0));
    p.hungry_s = gd.int(gd.get(d, 'hungry_s', 0));
    p.lonely_s = gd.int(gd.get(d, 'lonely_s', 0));
    p.away_since = gd.int(gd.get(d, 'away_since', 0));
    p.how = gd.str(gd.get(d, 'how', ''));
    p.came_at = gd.int(gd.get(d, 'came_at', 0));
    p.cause = gd.str(gd.get(d, 'cause', ''));
    p.died_at = gd.int(gd.get(d, 'died_at', 0));
    p.weight = gd.float(gd.get(d, 'weight', 0.0));  // absent before livestock
    p.young_at = gd.int(gd.get(d, 'young_at', 0));
    return p;
  }
}
