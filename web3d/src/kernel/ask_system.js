// 照译自 game/kernel/sim/ask_system.gd（逐行，不改逻辑）。
import * as gd from './gd.js';
import { AutonomySystem } from './autonomy_system.js';
import { OutingSystem } from './outing_system.js';
import { WishSystem } from './wish_system.js';
import { MoodSystem } from './mood_system.js';

/// Asks (a pack's optional asks.json): small, short-lived requests a person makes of the
/// player, shown as a bubble over their head. Each person holds at most one, on top of any
/// wish. An ask first waits for the player (`wait`, `wait_s` real seconds); help in that
/// window gives its `joy` to the praise need and a thank-you (the wave of a granted wish).
/// Ignored, it costs `ignored` of the praise need and the person either deals with it
/// themselves (`self`: kinds "need" and "do", for up to `ask_self_s` seconds) or lets it go.
/// Kinds:
/// - "need": formed when `need` falls below `below` (the lowest such need first); met by a
///   drag to anything that raises it, or an item that does; while waiting, the person does
///   not choose such actions on their own; afterwards they score `ask_self_factor` times
///   higher until one is started (their own choice: the weaker `self_factor` gains). It ends
///   quietly once the need is back above `above`. It is not formed while the player has
///   them at something that raises the need, and such a fix meets it when it ends.
/// - "praise": met by a praise.
/// - "hold": met by any drag (being picked up and set down by the player).
/// - "item": met by using one of `items` on them.
/// - "do": met by a drag (or an outing) to one of `actions`; while waiting they do not choose
///   those themselves, afterwards they score higher as for a need.
/// Every kind but "need" forms by chance: `ask_chance_per_hour` (looked at every
/// `ask_check_s` seconds), weighted by `weight`, doubled by a liked tag in `likes` and ruled
/// out by a disliked one. Nobody asks while asleep (a `slow` action), out, thanking, as a
/// baby (or a stage outside `stages`), within `ask_gap_s` of their last ask ending, nor for
/// an ask within `ask_again_s` after it last went unanswered; the depressed only ask
/// for needs. While the player is away nobody forms an ask and an ask that is waiting goes
/// straight to dealing with it, unpenalised. A pack without asks draws no randomness here
/// and changes nothing.
export class AskSystem {
  static KINDS = ["need", "praise", "hold", "item", "do"];


  static enabled(pack) {
    return !gd.is_empty(pack.asks);
  }


  /// The ask `p` holds right now as its pack entry, or {}.
  static current(world, p) {
    if (gd.is_empty(p.ask)) {
      return {};
    }
    return gd.get(world.pack.asks, gd.str(p.ask["id"]), {});
  }


  /// True while `p`'s ask still waits for the player.
  static waiting(p) {
    return !gd.is_empty(p.ask) && gd.str(gd.get(p.ask, "phase", "")) === "wait";
  }


  static step(world, dt) {
    const pack = world.pack;
    if (gd.is_empty(pack.asks)) {
      return;
    }
    const check = gd.maxi(gd.int(pack.cfg("ask_check_s")), 1);
    const look = world.now % check < gd.maxi(Math.trunc(dt), 1);
    for (const p of world.people) {
      if (!p.alive) {
        continue;
      }
      if (!gd.is_empty(p.ask)) {
        AskSystem._advance(world, p);
      } else if (look && !world.offline) {
        AskSystem._maybe_form(world, p, check);
      }
    }
  }


  /// The waiting ask runs out, the dealing with it runs out, or the need came back up.
  static _advance(world, p) {
    const e = AskSystem.current(world, p);
    if (gd.is_empty(e)) {
      p.ask = {};
      return;
    }
    const kind = gd.str(e["kind"]);
    if (kind === "need" && gd.float(gd.get(p.needs, gd.str(e["need"]), 100.0)) >= AskSystem.above(e)) {
      AskSystem._end(world, p, "ask_done", false);
      return;
    }
    const phase = gd.str(p.ask["phase"]);
    if (phase === "wait" && (world.offline || world.now >= gd.int(p.ask["until"]))) {
      // While the player is away nobody waits for them: no loss, no word of it.
      const ignored = !world.offline;
      if (ignored) {
        AskSystem._add_mood(world, p, -gd.float(gd.get(e, "ignored", world.pack.cfg("ask_ignored"))));
      }
      if (kind === "need" || kind === "do") {
        p.ask["phase"] = "self";
        p.ask["until"] = world.now + gd.int(world.pack.cfg("ask_self_s"));
        if (ignored) {
          world.emit("ask_ignored", {"person": p.uid, "ask": gd.str(e["id"])});
        }
      } else {
        AskSystem._end(world, p, ignored ? "ask_expired" : "ask_done", ignored);
      }
    } else if (phase === "self" && world.now >= gd.int(p.ask["until"])) {
      AskSystem._end(world, p, "ask_expired", true);
    }
  }


  /// Where an ask of kind "need" counts as met: its `above`, else 15 over `below` (at most 100).
  static above(e) {
    const a = gd.get(e, "above");
    return a != null ? gd.float(a) : gd.minf(gd.float(e["below"]) + 15.0, 100.0);
  }


  static _end(world, p, event, unanswered) {
    const id = gd.str(p.ask["id"]);
    p.ask = {};
    p.ask_last_t = world.now;
    // Not met: that ask stays away a while, whatever comes in between.
    for (const k of Object.keys(p.ask_again)) {
      if (gd.int(p.ask_again[k]) <= world.now) {
        gd.erase(p.ask_again, k);
      }
    }
    if (unanswered) {
      p.ask_again[id] = world.now + gd.int(world.pack.cfg("ask_again_s"));
    } else {
      gd.erase(p.ask_again, id);
    }
    world.emit(event, {"person": p.uid, "ask": id});
  }


  static _add_mood(world, p, amount) {
    const need = gd.str(world.pack.cfg("praise_need"));
    if (need !== "" && gd.has(p.needs, need)) {
      p.needs[need] = gd.clampf(gd.float(p.needs[need]) + amount, 0.0, 100.0);
    }
  }


  /// Whether `p` could ask anything now (not asleep, out, thanking, a baby, nor too soon).
  static _free_to_ask(world, p) {
    if (p.thanking(world.now) || world.now < p.ask_last_t + gd.int(world.pack.cfg("ask_gap_s"))) {
      return false;
    }
    if (p.stage(world.pack) === "baby" || OutingSystem.away(world, p)) {
      return false;
    }
    return gd.is_empty(p.current) || !gd.bool(gd.get(world.pack.actions[p.current["action"]], "slow", false));
  }


  static _maybe_form(world, p, check) {
    if (!AskSystem._free_to_ask(world, p)) {
      return;
    }
    const pack = world.pack;
    const stage = p.stage(pack);
    // A need first: the one furthest below its line.
    let best = "";
    let best_d = 0.0;
    for (const id of Object.keys(pack.asks)) {
      const e = pack.asks[id];
      if (gd.str(e["kind"]) !== "need" || !AskSystem._stage_ok(e, stage) || world.now < gd.int(gd.get(p.ask_again, id, 0))) {
        continue;
      }
      const v = gd.get(p.needs, gd.str(e["need"]));
      if (v == null || AutonomySystem.raising(world, p, gd.str(e["need"]), true)) {
        continue;  // (no asking for a bath from inside one)
      }
      const d = gd.float(e["below"]) - gd.float(v);
      if (d > best_d) {
        best = gd.str(id);
        best_d = d;
      }
    }
    if (best !== "") {
      AskSystem._form(world, p, best);
      return;
    }
    const chance = gd.float(pack.cfg("ask_chance_per_hour")) * check / 3600.0;
    if (chance <= 0.0 || p.mood === "depressed") {
      return;
    }
    const ids = [];
    const weights = [];
    for (const id of Object.keys(pack.asks)) {
      const e = pack.asks[id];
      if (gd.str(e["kind"]) === "need" || !AskSystem._stage_ok(e, stage) || world.now < gd.int(gd.get(p.ask_again, id, 0))) {
        continue;
      }
      let weight = gd.float(e["weight"]);
      let disliked = false;
      for (const t of e["likes"]) {
        if (gd.has(p.dislikes, t)) {
          disliked = true;
        } else if (gd.has(p.likes, t)) {
          weight *= 2.0;
        }
      }
      if (disliked || (gd.str(e["kind"]) === "do" && !AskSystem._any_doable(world, p, e["actions"]))) {
        continue;
      }
      ids.push(id);
      weights.push(weight);
    }
    if (gd.is_empty(ids) || !world.rng.chance(chance)) {
      return;
    }
    AskSystem._form(world, p, gd.str(world.rng.weighted_pick(ids, weights)));
  }


  static _stage_ok(e, stage) {
    const stages = e["stages"];
    return gd.is_empty(stages) || gd.has(stages, stage);
  }


  /// True when `p` could start one of `actions` now.
  static _any_doable(world, p, actions) {
    for (const a of actions) {
      if (AutonomySystem.can_do(world, p, gd.str(a), -1) === "") {
        return true;
      }
    }
    return false;
  }


  static _form(world, p, id) {
    const e = world.pack.asks[id];
    const wait = gd.int(gd.get(e, "wait_s", world.pack.cfg("ask_wait_s")));
    p.ask = {"id": id, "phase": "wait", "until": world.now + wait};
    world.emit("ask_formed", {"person": p.uid, "ask": id});
  }


  /// The player met `p`'s ask: its joy, a thank-you, and the attention counts as care.
  static helped(world, p) {
    const e = AskSystem.current(world, p);
    AskSystem._add_mood(world, p, gd.float(gd.get(e, "joy", 0.0)));
    p.thanks_until = world.now + WishSystem.thanks_seconds(world);
    p.share = {};
    MoodSystem.cared(world, p);
    AskSystem._end(world, p, "ask_helped", false);
  }


  /// After a player command that worked (`World.command`): whether it met someone's ask.
  static on_command(world, type, cmd) {
    if (gd.is_empty(world.pack.asks) || !["drag", "praise", "use_item", "go_out"].includes(type)) {
      return;
    }
    const p = world.person(gd.int(gd.get(cmd, "person", -1)));
    if (p == null || gd.is_empty(p.ask) || !p.alive) {
      return;
    }
    const e = AskSystem.current(world, p);
    let met = false;
    switch (gd.str(gd.get(e, "kind", ""))) {
      case "need":
        if (type === "use_item") {
          const item = gd.get(world.pack.items, gd.str(gd.get(cmd, "item", "")), {});
          met = gd.float(gd.get(gd.get(item, "needs", {}), gd.str(e["need"]), 0.0)) > 0.0;
        } else if (type !== "praise" && !gd.is_empty(p.current)) {
          met = gd.float(gd.get(world.pack.actions[p.current["action"]]["needs"], gd.str(e["need"]), 0.0)) > 0.0;
        }
        break;
      case "praise":
        met = type === "praise";
        break;
      case "hold":
        met = type === "drag";
        break;
      case "item":
        met = type === "use_item" && gd.has(e["items"], gd.str(gd.get(cmd, "item", "")));
        break;
      case "do":
        met = (type === "drag" || type === "go_out") && !gd.is_empty(p.current)
            && gd.has(e["actions"], gd.str(p.current["action"]));
        break;
    }
    if (met) {
      AskSystem.helped(world, p);
    }
  }


  /// `p` finished action `action_id` (`led`: the player brought them to it): a need ask that
  /// the action raised is met by the player there and then, with the thank-you. (An ask the
  /// drag itself met ended already; this is one that came up while they were at it.)
  static on_action_finished(world, p, action_id, led) {
    const e = AskSystem.current(world, p);
    if (led && gd.str(gd.get(e, "kind", "")) === "need"
        && gd.float(gd.get(world.pack.actions[action_id]["needs"], gd.str(e["need"]), 0.0)) > 0.0) {
      AskSystem.helped(world, p);
    }
  }


  /// `p` just chose action `action_id` on their own: dealing with their ask themselves ends it.
  static on_chosen(world, p, action_id) {
    if (gd.is_empty(p.ask) || gd.str(p.ask["phase"]) !== "self") {
      return;
    }
    const ix = gd.get(world.pack.autonomy_index, action_id);
    if (ix != null && AskSystem.fixers(world.pack, gd.str(p.ask["id"])).includes(gd.int(ix))) {
      AskSystem._end(world, p, "ask_self", false);
    }
  }


  /// By `AutonomySystem` index (`Info.idx`), the actions that meet ask `id` when the person does
  /// them: for a need, those that raise it; for "do", its actions; none for the rest. Kept on
  /// the pack.
  /// PackedInt32Array → 普通数组（元素是 int）。
  static fixers(pack, id) {
    const c = gd.get(pack.ask_fixers, id);
    if (c != null) {
      return c;
    }
    AutonomySystem._table(pack);  // fills `autonomy_index`
    const out = [];
    const e = gd.get(pack.asks, id, {});
    for (const aid of Object.keys(pack.actions)) {
      const ix = gd.get(pack.autonomy_index, aid);
      if (ix == null) {
        continue;
      }
      const a = pack.actions[aid];
      switch (gd.str(gd.get(e, "kind", ""))) {
        case "need":
          if (gd.float(gd.get(a["needs"], gd.str(e["need"]), 0.0)) > 0.0) {
            out.push(gd.int(ix));
          }
          break;
        case "do":
          if (gd.has(e["actions"], aid)) {
            out.push(gd.int(ix));
          }
          break;
      }
    }
    pack.ask_fixers[id] = out;
    return out;
  }


  /// The factor on the scores of `fixers` for `p` now: 0 while their ask waits for the player,
  /// `ask_self_factor` while they deal with it, 1 without an ask.
  static fix_factor(pack, p) {
    if (gd.is_empty(p.ask)) {
      return 1.0;
    }
    return gd.str(p.ask["phase"]) === "wait" ? 0.0 : gd.float(pack.cfg("ask_self_factor"));
  }
}
