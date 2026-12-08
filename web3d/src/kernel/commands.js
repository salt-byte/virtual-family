// 照 game/kernel/sim/commands.gd 逐行翻。
// Player commands: the only way the view layer acts on the sim. Every handler is
// `(world, cmd) -> {ok: bool, error: String, ...}`; later tasks register more here.
import * as gd from './gd.js';
import { AutonomySystem } from './autonomy_system.js';
import { IllnessSystem } from './illness_system.js';
import { PetSystem } from './pet_system.js';
import { OutingSystem } from './outing_system.js';
import { DishSystem } from './dish_system.js';
import { MessSystem } from './mess_system.js';
import { CollectibleSystem } from './collectible_system.js';
import { StorySystem } from './story_system.js';
import { WishSystem } from './wish_system.js';
import { MoodSystem } from './mood_system.js';
import { EconomySystem } from './economy_system.js';
import { MarketSystem } from './market_system.js';
import { FestivalSystem } from './festival_system.js';
import { LivelihoodSystem } from './livelihood_system.js';
import { HouseSystem } from './house_system.js';
import { FamilySystem } from './family_system.js';
import { LivestockSystem } from './livestock_system.js';
import { LetterSystem } from './letter_system.js';
import { ServiceSystem } from './service_system.js';

let _handlers = null;

export class Commands {
  // Seconds after an action ends during which it can still be praised or scolded.
  static JUDGE_WINDOW_S = 60;
  static HABIT_MIN = 0.25;
  static HABIT_MAX = 3.0;

  // 原文是 static var handlers = {...}（引用别的类的静态函数）；循环 import，第一次用时再建。
  // 顺序和原文一致。返回的是同一个对象，可以往里加。
  static get handlers() {
    if (_handlers === null) {
      _handlers = {
        drag: (w, c) => Commands._drag(w, c),
        praise: (w, c) => Commands._praise(w, c),
        scold: (w, c) => Commands._scold(w, c),
        buy: (w, c) => Commands._buy(w, c),
        use_item: (w, c) => Commands._use_item(w, c),
        place: (w, c) => HouseSystem.place(w, c),
        move: (w, c) => HouseSystem.move(w, c),
        sell_object: (w, c) => HouseSystem.sell(w, c),
        build_room: (w, c) => HouseSystem.build_room(w, c),
        adopt: (w, c) => FamilySystem.adopt(w, c),
        reroll: (w, c) => FamilySystem.reroll(w, c),
        answer_proposal: (w, c) => FamilySystem.answer_proposal(w, c),
        change_track: (w, c) => LivelihoodSystem.change_track(w, c),
        receive_visitor: (w, c) => StorySystem.receive_visitor(w, c),
        sell_collectible: (w, c) => CollectibleSystem.sell(w, c),
        buy_pet: (w, c) => PetSystem.buy(w, c),
        answer_stray: (w, c) => PetSystem.answer_stray(w, c),
        sell_pet: (w, c) => LivestockSystem.sell(w, c),
        answer_buyer: (w, c) => LivestockSystem.answer_buyer(w, c),
        go_out: (w, c) => OutingSystem.go_out(w, c),
        read_letter: (w, c) => LetterSystem.read(w, c),
        answer_letter: (w, c) => LetterSystem.answer(w, c),
        buy_service: (w, c) => ServiceSystem.buy(w, c),
        buy_secondhand: (w, c) => MarketSystem.buy_used(w, c),
        open_ticket: (w, c) => ServiceSystem.open_ticket(w, c),
        dismiss_candidate: (w, c) => ServiceSystem.dismiss_candidate(w, c),
      };
    }
    return _handlers;
  }

  static fail(error) {
    return { ok: false, error: error };
  }

  static success(extra = {}) {
    const r = { ok: true, error: '' };
    gd.merge(r, extra);
    return r;
  }

  static _drag(world, cmd) {
    const result = Commands._try_drag(world, cmd);
    // Dropping a sick, idle person shows their symptom, whether or not the drag worked.
    const p = world.person(gd.int(gd.get(cmd, 'person', -1)));
    if (p !== null) {
      // The player brought them to a fix the player leads: it pays in full.
      if (result.ok && !gd.is_empty(p.current)
          && AutonomySystem.player_led(world.pack.actions[p.current['action']])) {
        p.current['led'] = true;
      }
      IllnessSystem.show_symptom(world, p);
      if (result.ok) PetSystem.notice(world, 'dragged', p);
    }
    return result;
  }

  static _try_drag(world, cmd) {
    const p = world.person(gd.int(gd.get(cmd, 'person', -1)));
    if (p === null) return Commands.fail('no_person');
    if (OutingSystem.away(world, p)) return Commands.fail('away');
    if (gd.has(cmd, 'mess')) return Commands._drag_to_mess(world, p, gd.int(cmd['mess']));
    if (gd.has(cmd, 'collectible')) return Commands._drag_to_collectible(world, p, gd.int(cmd['collectible']));
    if (gd.has(cmd, 'story')) return Commands._drag_to_story(world, p, gd.str(cmd['story']));
    if (gd.has(cmd, 'tend')) return Commands._drag_to_baby(world, p, gd.int(cmd['tend']));
    if (gd.has(cmd, 'treat')) return Commands._drag_to_patient(world, p, gd.int(cmd['treat']));
    if (gd.has(cmd, 'pet')) return Commands._drag_to_pet(world, p, gd.int(cmd['pet']));
    const object_uid = gd.int(gd.get(cmd, 'object', -1));
    const o = world.object(object_uid);
    if (gd.is_empty(o)) return Commands.fail('no_object');
    let action_id = gd.str(gd.get(cmd, 'action', ''));
    if (action_id === '') {
      const meal = Commands._eat_at(world, p, object_uid);
      if (meal !== '') return Commands.success({ action: meal });
      const pick = Commands._pick_object_action(world, p, o);
      if (pick.error !== '') return Commands.fail(pick.error);
      action_id = pick.action;
    } else if (gd.str(gd.get(gd.get(world.pack.actions, action_id, {}), 'object', '')) !== gd.str(o['type'])) {
      return Commands.fail('no_action');
    }
    const reason = AutonomySystem.can_do(world, p, action_id, object_uid);
    if (reason !== '') return Commands.fail(reason);
    AutonomySystem.start(world, p, action_id, object_uid);
    return Commands.success({ action: action_id });
  }

  // Dropped on a table with food on it: starts the first action that eats one of the dishes
  // there (pack order) and returns its id; "" when there is none `p` can do.
  static _eat_at(world, p, object_uid) {
    for (const d of world.dishes) {
      if (gd.int(d.object_uid) !== object_uid) continue;
      for (const aid of Object.keys(world.pack.actions)) {
        const a = world.pack.actions[aid];
        if (!gd.has(a['eats'], d.type) || AutonomySystem.can_do(world, p, aid, -1) !== '') continue;
        if (DishSystem.first_free(world, [d.type], p) !== gd.int(d.uid)) continue;
        AutonomySystem.start(world, p, aid, -1, gd.int(d.uid));
        return gd.str(aid);
      }
    }
    return '';
  }

  // {action, error}: the first action of object `o`'s type that `p` can do on it now, else why not.
  static _pick_object_action(world, p, o) {
    let first_reason = '';
    let stage_only = false;
    // A fix the player leads (a bath, a rest) comes first when it would do `p` some good.
    const led = Commands._best_led_action(world, p, o);
    if (led !== '') return { action: led, error: '' };
    // A story's finale on this object comes first while it is open.
    for (const id of Object.keys(world.pack.actions)) {
      const a = world.pack.actions[id];
      if (gd.str(gd.get(a, 'completes_story', '')) !== '' && gd.str(a['object']) === gd.str(o['type'])
          && AutonomySystem.can_do(world, p, id, gd.int(o['uid'])) === '') {
        return { action: id, error: '' };
      }
    }
    for (const id of Object.keys(world.pack.actions)) {
      if (gd.str(world.pack.actions[id]['object']) !== gd.str(o['type'])) continue;
      const why = AutonomySystem.can_do(world, p, id, gd.int(o['uid']));
      switch (why) {
        case '':
          return { action: id, error: '' };
        case 'dead':
          return { action: '', error: why };
        case 'stage':
          stage_only = true;
          break;
        default:
          if (first_reason === '') first_reason = why;
      }
    }
    if (first_reason === '') first_reason = stage_only ? 'stage' : 'no_action';
    return { action: '', error: first_reason };
  }

  // Of the player-led actions on object `o`'s type that `p` can do there now, the one whose
  // full gains would give `p` the most ("" for none that gives anything).
  static _best_led_action(world, p, o) {
    let best = '';
    let best_g = 0.0;
    for (const id of Object.keys(world.pack.actions)) {
      const a = world.pack.actions[id];
      if (gd.str(a['object']) !== gd.str(o['type']) || !AutonomySystem.player_led(a)) continue;
      let g = 0.0;
      for (const n of Object.keys(a['needs'])) {
        if (gd.has(p.needs, n)) {
          const room = 100.0 - gd.float(p.needs[n]);
          g += gd.minf(gd.maxf(gd.float(a['needs'][n]), 0.0), room) * room / 100.0;
        }
      }
      if (g > best_g && AutonomySystem.can_do(world, p, id, gd.int(o['uid'])) === '') {
        best = gd.str(id);
        best_g = g;
      }
    }
    return best;
  }

  static _drag_to_mess(world, p, mess_uid) {
    const m = MessSystem.find(world, mess_uid);
    if (gd.is_empty(m)) return Commands.fail('no_target');
    if (MessSystem.claimed_by_other(world, mess_uid, p)) return Commands.fail('busy');
    let first_reason = 'no_action';
    for (const id of Object.keys(world.pack.actions)) {
      if (gd.str(world.pack.actions[id]['cleans']) !== gd.str(m['type'])) continue;
      const why = AutonomySystem.can_do(world, p, id, -1);
      if (why === '') {
        AutonomySystem.start(world, p, id, -1, mess_uid);
        return Commands.success({ action: id });
      }
      if (first_reason === 'no_action') first_reason = why;
    }
    return Commands.fail(first_reason);
  }

  static _drag_to_collectible(world, p, uid) {
    if (gd.is_empty(CollectibleSystem.find(world, uid))) return Commands.fail('no_target');
    if (CollectibleSystem.claimed_by_other(world, uid, p)) return Commands.fail('busy');
    let first_reason = 'no_action';
    for (const id of Object.keys(world.pack.actions)) {
      if (!gd.bool(world.pack.actions[id]['picks'])) continue;
      const why = AutonomySystem.can_do(world, p, id, -1);
      if (why === '') {
        AutonomySystem.start(world, p, id, -1, uid);
        return Commands.success({ action: id });
      }
      if (first_reason === 'no_action') first_reason = why;
    }
    return Commands.fail(first_reason);
  }

  // Dropping someone on a baby: of the actions that care for babies (`tends`), the one that
  // gives this baby most of what it lacks (pack order on a tie) that `p` can do now.
  static _drag_to_baby(world, p, uid) {
    const b = world.person(uid);
    if (b === null || b === p || !b.alive || b.stage(world.pack) !== 'baby') return Commands.fail('no_target');
    if (AutonomySystem.target_claimed(world, uid, 'person', p)) return Commands.fail('busy');
    const ranked = [];
    for (const id of Object.keys(world.pack.actions)) {
      const tends = gd.get(world.pack.actions[id], 'tends', {});
      if (gd.is_empty(tends)) continue;
      let g = 0.0;
      for (const n of Object.keys(tends)) {
        const room = 100.0 - gd.float(gd.get(b.needs, n, 100.0));
        g += gd.minf(gd.maxf(gd.float(tends[n]), 0.0), room) * room / 100.0;
      }
      let j = ranked.length;
      while (j > 0 && g > gd.float(ranked[j - 1][1])) j -= 1;
      ranked.splice(j, 0, [id, g]);
    }
    let first_reason = 'no_action';
    for (const r of ranked) {
      const why = AutonomySystem.can_do(world, p, gd.str(r[0]), -1);
      if (why === '') {
        AutonomySystem.start(world, p, gd.str(r[0]), -1, uid);
        return Commands.success({ action: gd.str(r[0]) });
      }
      if (first_reason === 'no_action') first_reason = why;
    }
    return Commands.fail(first_reason);
  }

  // Dropping someone who knows medicine on a sick member of the family.
  static _drag_to_patient(world, p, uid) {
    const q = world.person(uid);
    if (q === null || q === p || !q.alive || OutingSystem.away(world, q)) return Commands.fail('no_target');
    if (q.illness === '') return Commands.fail('not_ill');
    if (!IllnessSystem.treatable(world, q, p)) return Commands.fail('busy');
    let first_reason = 'no_action';
    for (const id of Object.keys(world.pack.actions)) {
      if (!IllnessSystem.treats(world.pack.actions[id])) continue;
      const why = AutonomySystem.can_do(world, p, gd.str(id), -1);
      if (why === '') {
        AutonomySystem.start(world, p, gd.str(id), -1, uid);
        return Commands.success({ action: gd.str(id) });
      }
      if (first_reason === 'no_action') first_reason = why;
    }
    return Commands.fail(first_reason);
  }

  // Dropping someone on a pet: of the actions that look after pets and suit this one, the one
  // that gives it most of what it lacks (a cure first while it is ill; pack order on a tie).
  static _drag_to_pet(world, p, uid) {
    const pet = PetSystem.find(world, uid);
    if (pet === null || pet === undefined || !pet.home()) return Commands.fail('no_target');
    if (PetSystem.held(world, pet, p)) return Commands.fail('busy');
    const ranked = [];
    for (const id of Object.keys(world.pack.actions)) {
      const a = world.pack.actions[id];
      if (AutonomySystem.target_kind(a) !== AutonomySystem.TARGET_PET || !PetSystem.suits(a, pet)) continue;
      const ids = [];
      const gains = [];
      const needs = gd.get(a['pet'], 'needs', {});
      for (const n of Object.keys(needs)) {
        ids.push(gd.str(n));
        gains.push(gd.maxf(gd.float(needs[n]), 0.0));
      }
      const g = PetSystem._gain_for(pet, ids, gains) + (gd.bool(gd.get(a['pet'], 'cures', false)) ? 1000.0 : 0.0);
      let j = ranked.length;
      while (j > 0 && g > gd.float(ranked[j - 1][1])) j -= 1;
      ranked.splice(j, 0, [id, g]);
    }
    let first_reason = 'no_action';
    for (const r of ranked) {
      let why = AutonomySystem.can_do(world, p, gd.str(r[0]), -1);
      if (why === 'no_target') why = '';  // another pet may be spoken for; this one is free
      if (why === '') {
        AutonomySystem.start(world, p, gd.str(r[0]), -1, uid);
        return Commands.success({ action: gd.str(r[0]) });
      }
      if (first_reason === 'no_action') first_reason = why;
    }
    return Commands.fail(first_reason);
  }

  // Dropping someone on a story's dig mark starts the action that completes that story there.
  static _drag_to_story(world, p, sid) {
    let mark = {};
    for (const m of StorySystem.marks(world)) {
      if (m['story'] === sid && gd.truthy(gd.get(m, 'dig', false))) mark = m;
    }
    if (gd.is_empty(mark)) return Commands.fail('no_target');
    const id = StorySystem.finale_action(world.pack, sid);
    if (id === '') return Commands.fail('no_action');
    if (world.people.some(q => q !== p && q.alive && !gd.is_empty(q.current) && q.current['action'] === id)) {
      return Commands.fail('busy');
    }
    const why = AutonomySystem.can_do(world, p, id, -1);
    if (why !== '') return Commands.fail(why);
    AutonomySystem.start(world, p, id, -1);
    p.current['room'] = gd.str(mark['room']);
    return Commands.success({ action: id });
  }

  static _praise(world, cmd) {
    const r = Commands._judge(world, cmd, true);
    if (r.ok) WishSystem.on_praised(world, world.person(gd.int(gd.get(cmd, 'person', -1))));
    return r;
  }

  static _scold(world, cmd) {
    return Commands._judge(world, cmd, false);
  }

  static _judge(world, cmd, praise) {
    const p = world.person(gd.int(gd.get(cmd, 'person', -1)));
    if (p === null) return Commands.fail('no_person');
    if (!p.alive) return Commands.fail('dead');
    if (OutingSystem.away(world, p)) return Commands.fail('away');
    let id = '';
    if (!gd.is_empty(p.current)) {
      id = gd.str(p.current['action']);
    } else if (p.last_action !== '' && world.now - p.last_action_t <= Commands.JUDGE_WINDOW_S) {
      id = p.last_action;
    }
    if (id === '') return Commands.fail('nothing_to_judge');
    if (!gd.bool(gd.get(world.pack.actions[id], 'praiseable', true))) return Commands.fail('not_praiseable');
    const need = gd.str(world.pack.cfg('praise_need'));
    if (praise) {
      const window_s = gd.int(world.pack.cfg('praise_window_min')) * 60;
      p.praise_times = p.praise_times.filter(t => world.now - gd.int(t) <= window_s);
      if (p.praise_times.length >= gd.int(world.pack.cfg('praise_annoy_count'))) return Commands.fail('annoyed');
      p.praise_times.push(world.now);
      MoodSystem.cared(world, p);
      if (need !== '' && gd.has(p.needs, need)) {
        p.needs[need] = gd.clampf(gd.float(p.needs[need]) + gd.float(world.pack.cfg('praise_gain')), 0.0, 100.0);
      }
    }
    const factor = praise ? 1.25 : 0.8;
    p.habits[id] = gd.clampf(gd.float(gd.get(p.habits, id, 1.0)) * factor, Commands.HABIT_MIN, Commands.HABIT_MAX);
    return Commands.success({ action: id });
  }

  static _buy(world, cmd) {
    const id = gd.str(gd.get(cmd, 'item', ''));
    const item = gd.get(world.pack.items, id, {});
    if (gd.is_empty(item)) return Commands.fail('no_item');
    const qty = gd.int(gd.get(cmd, 'qty', 1));
    if (qty < 1) return Commands.fail('bad_qty');
    if (!Commands.on_sale(world, id)) return Commands.fail('not_festival');
    if (!EconomySystem.spend(world, gd.int(item['price']) * qty)) return Commands.fail('no_money');
    MarketSystem.give_item(world, id, qty);
    return Commands.success();
  }

  // Whether the shop sells item `id` now: an item that lists `festivals` only while one of them is on.
  static on_sale(world, id) {
    return FestivalSystem.allows(world, gd.get(gd.get(world.pack.items, id, {}), 'festivals', []));
  }

  static _use_item(world, cmd) {
    if (gd.has(cmd, 'pet')) return PetSystem.use_item(world, cmd);
    const id = gd.str(gd.get(cmd, 'item', ''));
    if (gd.int(gd.get(world.inventory, id, 0)) < 1) return Commands.fail('no_item');
    const p = world.person(gd.int(gd.get(cmd, 'person', -1)));
    if (p === null || !p.alive) return Commands.fail('no_person');
    if (OutingSystem.away(world, p)) return Commands.fail('away');
    const item = world.pack.items[id];
    const cures = gd.str(item['cures']);
    world.inventory[id] = gd.int(world.inventory[id]) - 1;
    if (cures !== '') {
      if (p.illness !== cures) return Commands.fail('wrong_medicine');  // the item is spent anyway
      IllnessSystem.cure(world, p);
    }
    const needs = item['needs'];
    for (const n of Object.keys(needs)) {
      if (gd.has(p.needs, n)) p.needs[n] = gd.clampf(gd.float(p.needs[n]) + gd.float(needs[n]), 0.0, 100.0);
    }
    // Learning from it: progress for a grown-up in that livelihood (when fit to work), a tally
    // toward choosing a livelihood for a child.
    const work = gd.get(item, 'work', {});
    if (!gd.is_empty(work) && p.track === gd.str(gd.get(work, 'track', '')) && ['adult', 'elder'].includes(p.stage(world.pack))
        && EconomySystem._fit_to_work(world, p)) {
      EconomySystem.add_progress(world, p, gd.float(gd.get(work, 'minutes', 0)));
    }
    if (p.stage(world.pack) === 'child' && LivelihoodSystem.has_choice(world.pack)) {
      const tally = gd.get(item, 'childhood', {});
      for (const a of Object.keys(tally)) {
        p.childhood[gd.str(a)] = gd.int(gd.get(p.childhood, gd.str(a), 0)) + gd.int(tally[a]);
      }
    }
    MoodSystem.cared(world, p);
    WishSystem.on_item_used(world, p, id);
    return Commands.success();
  }
}
