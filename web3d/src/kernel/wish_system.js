// 照译自 game/kernel/sim/wish_system.gd（逐行，不改逻辑）。
import * as gd from './gd.js';
import { PetSystem } from './pet_system.js';
import { AutonomySystem } from './autonomy_system.js';
import { MoodSystem } from './mood_system.js';
import { FamilySystem } from './family_system.js';
import { BirthSystem } from './birth_system.js';

/// Wishes (a pack's optional wishes.json): each person holds at most one. A wish names what
/// would please them; the player grants it, and the person's praise need rises by the wish's
/// `joy` while they stop to thank the player. Kinds:
/// - "item": the player uses that shop item on them (`use_item`)
/// - "object": the household owns an object of that type
/// - "room": that room is built
/// - "praise": the player praises them
/// - "married": they marry (only whom the next proposal would be for may wish it)
/// - "baby": a child is born to them (only a married grown-up who could have one now)
/// - "pet": an animal of that kind (`pet`) lives in the house
/// - "need": a body wish, formed when that need falls below `below` and granted once it is
///   back above `above` (at once when an action that raises it ends, see
///   `on_action_finished`); it takes the place of any other wish, and is not formed while
///   the player has them at something that raises that need
/// - "do": they finish one of the wished `actions` themselves (going to the market, setting
///   off firecrackers); while they hold it those actions score `wish_do_factor` times higher
///   for them, and it does not run out while they are doing one
/// A wish that names a `festival` is only formed while that festival is on (see
/// `FestivalSystem`, which also hands them out when it begins) and ends with it, unpenalised.
/// A mood wish that runs out (`ttl_hours`) costs `wish_miss_penalty` of the praise need; a
/// body wish just ends. Babies and the depressed form no wishes, and nobody forms one while
/// the player is away. A pack without wishes draws no randomness here.
export class WishSystem {
  static KINDS = ["item", "object", "room", "praise", "need", "married", "baby", "pet", "do"];


  /// Runs once per game minute (on the step that starts one); granting by item or praise
  /// happens at once through the commands.
  static step(world, dt) {
    if (world.now % 60 >= Math.trunc(dt)) {
      return;
    }
    const pack = world.pack;
    if (gd.is_empty(pack.wishes)) {
      return;
    }
    // The looks at forming a wish: mood wishes every `wish_check_min`, body wishes every
    // `need_wish_check_min` (both 60 by default: at the turn of each hour).
    const mood_look = WishSystem._turned(world, dt, gd.int(pack.cfg("wish_check_min")));
    const body_look = WishSystem._turned(world, dt, gd.int(pack.cfg("need_wish_check_min")));
    for (const p of world.people) {
      if (!p.alive) {
        continue;
      }
      if (!gd.is_empty(p.wish)) {
        const w = gd.get(pack.wishes, gd.str(p.wish["id"]), {});
        if (gd.is_empty(w)) {
          p.wish = {};
        } else if (WishSystem._met(world, p, w) && !WishSystem._led_to_it(world, p, w)) {
          WishSystem.grant(world, p);
          continue;
        } else if (gd.str(w["festival"]) !== "" && gd.str(w["festival"]) !== world.festival) {
          WishSystem._expire(world, p, w, false);
        } else if (world.now >= gd.int(p.wish["expires_at"]) && !WishSystem._doing_wished(p, w)) {
          WishSystem._expire(world, p, w);
        }
      }
      if ((mood_look || body_look) && !world.offline) {
        WishSystem._maybe_form(world, p, body_look, mood_look);
      }
    }
  }


  /// True on the step that starts a new span of `minutes` game minutes.
  static _turned(world, dt, minutes) {
    return world.now % (gd.maxi(minutes, 1) * 60) < gd.maxi(Math.trunc(dt), 60);
  }


  /// Whether a wish of a kind that is checked by looking at the world holds now.
  static _met(world, p, w) {
    switch (gd.str(w["kind"])) {
      case "need":
        return gd.float(gd.get(p.needs, gd.str(w["need"]), 0.0)) >= gd.float(w["above"]);
      case "object": {
        const type = gd.str(w["object"]);
        return world.objects.some(o => o.type === type);
      }
      case "room":
        return gd.has(world.rooms_built, gd.str(w["room"]));
      case "pet":
        return PetSystem.has_kind(world, gd.str(w["pet"]));
    }
    return false;
  }


  /// True while the player has `p` at something that raises the need their body wish `w`
  /// names: that grants it when it ends (`on_action_finished`), thank-you and all, not midway.
  static _led_to_it(world, p, w) {
    return gd.str(w["kind"]) === "need" && AutonomySystem.raising(world, p, gd.str(w["need"]), true);
  }


  /// True while `p` is doing one of the actions their "do" wish `w` asks for.
  static _doing_wished(p, w) {
    return !gd.is_empty(p.current) && gd.has(w["actions"], gd.str(p.current["action"]));
  }


  static _expire(world, p, w, penalty = true) {
    const id = gd.str(p.wish["id"]);
    p.wish = {};
    p.wish_last = id;
    if (penalty && gd.str(w["kind"]) !== "need" && !world.offline) {
      WishSystem._add_mood(world, p, -gd.float(world.pack.cfg("wish_miss_penalty")));
    }
    world.emit("wish_expired", {"person": p.uid, "wish": id});
  }


  static _add_mood(world, p, amount) {
    const need = gd.str(world.pack.cfg("praise_need"));
    if (need !== "" && gd.has(p.needs, need)) {
      p.needs[need] = gd.clampf(gd.float(p.needs[need]) + amount, 0.0, 100.0);
    }
  }


  /// Grants `p`'s wish: the praise need rises by its `joy` and they stop to thank the player.
  static grant(world, p) {
    if (gd.is_empty(p.wish)) {
      return;
    }
    const id = gd.str(p.wish["id"]);
    const w = gd.get(world.pack.wishes, id, {});
    p.wish = {};
    p.wish_last = id;
    WishSystem._add_mood(world, p, gd.float(gd.get(w, "joy", 0.0)));
    p.thanks_until = world.now + WishSystem.thanks_seconds(world);
    p.share = {};  // the wave is a thank-you now, not news of earnings
    MoodSystem.cared(world, p);
    world.emit("wish_granted", {"person": p.uid, "wish": id});
  }


  /// How long the thanks lasts in real seconds: `wish_thanks_min` on the fast action clock,
  /// rounded up to whole steps (at least one).
  static thanks_seconds(world) {
    const full = gd.float(world.pack.cfg("wish_thanks_min")) * 60.0 / gd.float(world.pack.cfg("action_speed"));
    return gd.maxi(Math.ceil(full / world.step_s - 1e-9), 1) * world.step_s;
  }


  /// The player used `item` on `p` (successfully): grants an item wish for it, or a body
  /// wish the item has just met (at once, not at the next minute's look).
  static on_item_used(world, p, item) {
    if (WishSystem._wants(world, p, "item", "item", item)) {
      WishSystem.grant(world, p);
    } else if (WishSystem._wants(world, p, "need", "", "") && WishSystem._met(world, p, WishSystem.current(world, p))) {
      WishSystem.grant(world, p);
    }
  }


  /// `p` just married: grants a "married" wish.
  static on_married(world, p) {
    if (p != null && WishSystem._wants(world, p, "married", "", "")) {
      WishSystem.grant(world, p);
    }
  }


  /// A child was just born to `p`: grants a "baby" wish.
  static on_birth(world, p) {
    if (p != null && WishSystem._wants(world, p, "baby", "", "")) {
      WishSystem.grant(world, p);
    }
  }


  /// `p` finished action `action_id` (`led`: the player brought them to it): grants a "do"
  /// wish that asks for it, and a body wish for a need the action raises, at once: always when
  /// the player led them there (a bath the player gave meets the wish for one, wherever it
  /// left the need), else once the need is back above the wish's `above`.
  static on_action_finished(world, p, action_id, led = false) {
    const w = WishSystem.current(world, p);
    switch (gd.str(gd.get(w, "kind", ""))) {
      case "do":
        if (gd.has(w["actions"], action_id)) {
          WishSystem.grant(world, p);
        }
        break;
      case "need": {
        const gain = gd.float(gd.get(world.pack.actions[action_id]["needs"], gd.str(w["need"]), 0.0));
        if (gain > 0.0 && (led || WishSystem._met(world, p, w))) {
          WishSystem.grant(world, p);
        }
        break;
      }
    }
  }


  /// True while `p` is doing something that raises the need their body wish names (sitting in
  /// the bath they wished for): the wish is being met, so the view does not show it.
  static being_met(world, p) {
    const w = WishSystem.current(world, p);
    return gd.str(gd.get(w, "kind", "")) === "need" && AutonomySystem.raising(world, p, gd.str(w["need"]));
  }


  /// The actions `p`'s wish asks them to do ([] unless it is a "do" wish).
  static wished_actions(world, p) {
    const w = gd.get(world.pack.wishes, gd.str(gd.get(p.wish, "id", "")), {});
    return gd.str(gd.get(w, "kind", "")) === "do" ? w["actions"] : [];
  }


  /// Festival `fid` began: everyone without a wish who could form one forms one of its
  /// wishes with chance `wish_chance` (not babies, the depressed, those asleep, nor while the
  /// player is away).
  static start_festival(world, fid) {
    if (world.offline || gd.is_empty(world.pack.wishes)) {
      return;
    }
    const chance = gd.float(gd.get(world.pack.festivals[fid], "wish_chance", 0.0));
    for (const p of world.people) {
      if (!p.alive || !gd.is_empty(p.wish) || p.stage(world.pack) === "baby" || p.mood === "depressed") {
        continue;
      }
      if (!gd.is_empty(p.current) && gd.bool(gd.get(world.pack.actions[p.current["action"]], "slow", false))) {
        continue;
      }
      const pool = WishSystem._eligible(world, p, false, fid);
      if (gd.is_empty(pool) || !world.rng.chance(chance)) {
        continue;
      }
      WishSystem._form(world, p, pool);
    }
  }


  /// Festival `fid` is over: the wishes that named it end, unpenalised.
  static end_festival(world, fid) {
    for (const p of world.people) {
      const w = WishSystem.current(world, p);
      if (p.alive && !gd.is_empty(w) && gd.str(w["festival"]) === fid) {
        WishSystem._expire(world, p, w, false);
      }
    }
  }


  /// The player praised `p`: grants a praise wish.
  static on_praised(world, p) {
    if (WishSystem._wants(world, p, "praise", "", "")) {
      WishSystem.grant(world, p);
    }
  }


  static _wants(world, p, kind, key, value) {
    if (gd.is_empty(p.wish)) {
      return false;
    }
    const w = gd.get(world.pack.wishes, gd.str(p.wish["id"]), {});
    return gd.str(gd.get(w, "kind", "")) === kind && (key === "" || gd.str(gd.get(w, key, "")) === value);
  }


  /// The wish `p` holds right now as its pack entry, or {}.
  static current(world, p) {
    if (gd.is_empty(p.wish)) {
      return {};
    }
    return gd.get(world.pack.wishes, gd.str(p.wish["id"]), {});
  }


  /// `body`: look for a body wish; `mood`: look for a mood wish (the chance per hour scaled
  /// to `wish_check_min`).
  static _maybe_form(world, p, body_look = true, mood_look = true) {
    const pack = world.pack;
    if (p.stage(pack) === "baby" || p.mood === "depressed") {
      return;
    }
    const held = WishSystem.current(world, p);
    if (gd.str(gd.get(held, "kind", "")) === "need") {
      return;
    }
    // A body wish comes first, also in place of a mood wish.
    if (body_look) {
      const body = WishSystem._eligible(world, p, true);
      if (!gd.is_empty(body)) {
        WishSystem._form(world, p, body);
        return;
      }
    }
    if (!gd.is_empty(held) || !mood_look) {
      return;
    }
    const look = gd.float(pack.cfg("wish_check_min")) / 60.0;
    if (!world.rng.chance(gd.float(pack.cfg("wish_chance_per_hour")) * look)) {
      return;
    }
    const mood = WishSystem._eligible(world, p, false);
    if (!gd.is_empty(mood)) {
      WishSystem._form(world, p, mood);
    }
  }


  /// [ids, weights] of the wishes `p` could form now: body wishes (`body`) or the others;
  /// with `only_festival`, just the wishes of that festival.
  static _eligible(world, p, body, only_festival = "") {
    const ids = [];
    const weights = [];
    const stage = p.stage(world.pack);
    for (const id of Object.keys(world.pack.wishes)) {
      const w = world.pack.wishes[id];
      const kind = gd.str(w["kind"]);
      const fest = gd.str(w["festival"]);
      // The same wish twice running is passed over, except a festival's: that comes round
      // again only a year later.
      if ((kind === "need") !== body || (!body && id === p.wish_last && fest === "")) {
        continue;
      }
      if ((fest !== "" && fest !== world.festival) || (only_festival !== "" && fest !== only_festival)) {
        continue;
      }
      const stages = w["stages"];
      if (!gd.is_empty(stages) && !gd.has(stages, stage)) {
        continue;
      }
      let weight = gd.float(w["weight"]);
      let disliked = false;
      for (const t of w["likes"]) {
        if (gd.has(p.dislikes, t)) {
          disliked = true;
        } else if (gd.has(p.likes, t)) {
          weight *= 2.0;
        }
      }
      if (disliked || weight <= 0.0) {
        continue;
      }
      let skip = false;
      switch (kind) {
        case "need":
          if (gd.float(gd.get(p.needs, gd.str(w["need"]), 100.0)) >= gd.float(w["below"])
              || AutonomySystem.raising(world, p, gd.str(w["need"]), true)) {
            skip = true;
          }
          break;
        case "object":
        case "room":
        case "pet":
          if (WishSystem._met(world, p, w)) {
            skip = true;
          }
          break;
        case "married":
          if (FamilySystem.proposal_target(world) !== p) {
            skip = true;
          }
          break;
        case "baby":
          if (!BirthSystem.could_want_child(world, p)) {
            skip = true;
          }
          break;
      }
      if (skip) {
        continue;
      }
      ids.push(id);
      weights.push(weight);
    }
    return gd.is_empty(ids) ? [] : [ids, weights];
  }


  static _form(world, p, pool) {
    const id = gd.str(world.rng.weighted_pick(pool[0], pool[1]));
    const w = world.pack.wishes[id];
    p.wish = {"id": id, "expires_at": world.now + Math.trunc(gd.float(w["ttl_hours"]) * 3600.0)};
    world.emit("wish_formed", {"person": p.uid, "wish": id});
  }
}
