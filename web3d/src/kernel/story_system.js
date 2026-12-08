// 照译自 game/kernel/sim/story_system.gd（逐行，不改逻辑）。
import * as gd from './gd.js';
import { ServiceSystem } from './service_system.js';
import { AutonomySystem } from './autonomy_system.js';
import { EconomySystem } from './economy_system.js';
import { Commands } from './commands.js';

/// Old stories of the house (a pack's optional stories.json). A story unlocks on a condition
/// (`unlock.type`: "start" after the first adoption, "generation_at_least" with
/// `generation`, "room_built" with `room`, "random": at the turn of each local day with the
/// chance `chance_per_day`, while no other "random" story is unfinished); then its
/// fragments turn up one at a time, in order, as special collectibles (a collectible entry
/// with a `story` key whose `type` is the fragment id) in the story's places, rarer than
/// ordinary finds. A picked fragment is kept, never sold. When half of them are found (rounded up, with at least three) the story
/// "stirs" (event `story_stirred`; the pack's `midpoint` line). Once all are found the finale
/// opens (`finale.kind`):
/// - "visitor_gift": a visitor waits at the gate; `receive_visitor` takes `money` and adds the
///   keepsake object type `object` to the house
/// - "offering": the action that `completes_story` this story (on an object) becomes
///   possible; when someone finishes it the story is done and its `blessing` holds for good
/// - "dig": a marked cell (`room`, `x`, `y`) appears; dragging someone onto it starts the
///   action that `completes_story` it, which pays `money` when finished
/// - "scene": it ends there: pays `money` and puts the `keepsake` collectible (one whose
///   `keepsake` is set) into the box
/// World state: `world.stories` story id -> {found: [fragment ids], stage}, stage "open",
/// "finale" or "done"; a story missing there is still locked. A pack without stories draws
/// no randomness here.
export class StorySystem {
  static UNLOCKS = ["start", "generation_at_least", "room_built", "random"];
  static FINALES = ["visitor_gift", "offering", "dig", "scene"];


  /// Runs once per game minute (on the step that starts one), as if a minute had passed.
  static step(world, dt) {
    if (world.now % 60 >= Math.trunc(dt)) {
      return;
    }
    const pack = world.pack;
    if (gd.is_empty(pack.stories) || world.phase !== "living") {
      return;
    }
    dt = gd.maxf(dt, 60.0);
    for (const sid of Object.keys(pack.stories)) {
      if (!gd.has(world.stories, sid) && StorySystem._unlock_met(world, pack.stories[sid]["unlock"], dt)) {
        world.stories[sid] = {"found": [], "stage": "open"};
        world.emit("story_unlocked", {"story": sid});
      }
    }
    if (StorySystem._fragment_lying(world) || gd.is_empty(StorySystem._waiting(world))) {
      return;
    }
    if (world.rng.chance(1.0 / gd.float(pack.cfg("story_interval_min")) * (dt / 60.0) * ServiceSystem.drop_factor(world))) {
      StorySystem.spawn_fragment(world);
    }
  }


  static _unlock_met(world, u, dt = 60.0) {
    switch (gd.str(gd.get(u, "type", ""))) {
      case "random":
        // One roll per local day, on its first minute.
        return world.adopted_once && gd.posmod(world.now + world.utc_offset, 86400) < Math.trunc(dt)
            && !StorySystem._random_open(world) && world.rng.chance(gd.float(gd.get(u, "chance_per_day", 0.0)));
      case "start":
        return world.adopted_once;
      case "generation_at_least": {
        const n = gd.int(gd.get(u, "generation", 0));
        return world.people.some(p => p.generation >= n);
      }
      case "room_built":
        return gd.has(world.rooms_built, gd.str(gd.get(u, "room", "")));
    }
    return false;
  }


  /// True while a story that unlocked by chance is not finished yet.
  static _random_open(world) {
    for (const sid of Object.keys(world.stories)) {
      if (gd.str(world.stories[sid]["stage"]) !== "done"
          && gd.str(gd.get(world.pack.stories[sid]["unlock"], "type", "")) === "random") {
        return true;
      }
    }
    return false;
  }


  static _fragment_lying(world) {
    for (const c of world.collectibles) {
      if (gd.has(c, "story")) {
        return true;
      }
    }
    return false;
  }


  /// The story ids whose next fragment may turn up now (open, a fragment left, its hours).
  static _waiting(world) {
    const out = [];
    const hour = world.local_hour();
    for (const sid of Object.keys(world.stories)) {
      if (gd.str(world.stories[sid]["stage"]) !== "open") {
        continue;
      }
      const f = StorySystem.next_fragment(world, sid);
      if (gd.is_empty(f)) {
        continue;
      }
      const hours = gd.get(f, "hours", gd.get(world.pack.stories[sid], "hours", []));
      if (hours.length === 2 && !AutonomySystem._in_hours(hour, hours)) {
        continue;
      }
      out.push(sid);
    }
    return out;
  }


  /// The first fragment of the story not found yet, or {}.
  static next_fragment(world, sid) {
    const st = gd.get(world.stories, sid, {});
    const found = gd.get(st, "found", []);
    for (const f of world.pack.stories[sid]["fragments"]) {
      if (!gd.has(found, gd.str(f["id"]))) {
        return f;
      }
    }
    return {};
  }


  /// The fragment entry `fid` of story `sid`, or {}.
  static fragment(pack, sid, fid) {
    for (const f of gd.get(gd.get(pack.stories, sid, {}), "fragments", [])) {
      if (gd.str(f["id"]) === fid) {
        return f;
      }
    }
    return {};
  }


  /// Puts the next fragment of a waiting story on the ground and returns its uid; -1 when no
  /// story waits or there is nowhere to put it. Places: the fragment's `rooms`, else the
  /// story's, that are built; else any built outdoor room. `only`: that story or nothing.
  static spawn_fragment(world, only = "") {
    let waiting = StorySystem._waiting(world);
    if (only !== "") {
      waiting = waiting.filter(s => s === only);
    }
    if (gd.is_empty(waiting)) {
      return -1;
    }
    const sid = waiting.length === 1 ? gd.str(waiting[0]) : gd.str(world.rng.pick(waiting));
    const f = StorySystem.next_fragment(world, sid);
    const story = world.pack.stories[sid];
    const wanted = gd.get(f, "rooms", gd.get(story, "rooms", []));
    let rooms = wanted.filter(r => gd.has(world.rooms_built, r));
    if (gd.is_empty(rooms)) {
      rooms = world.rooms_built.filter(r => gd.bool(world.pack.rooms[r]["outdoor"]));
    }
    if (gd.is_empty(rooms)) {
      return -1;
    }
    const room = gd.str(world.rng.pick(rooms));
    const r = world.pack.rooms[room];
    const uid = world.next_uid();
    // 字典字面量里的求值顺序：x 先 y 后（RNG 顺序照原文）
    world.collectibles.push({"uid": uid, "type": gd.str(f["id"]), "story": sid, "room": room,
      "x": world.rng.randi_range(0, gd.int(r["w"]) - 1), "y": world.rng.randi_range(0, gd.int(r["h"]) - 1),
      "expires_at": world.now + gd.int(world.pack.cfg("story_ttl_min")) * 60});
    world.emit("collectible_spawned", {"uid": uid, "kind": gd.str(f["id"]), "room": room, "story": sid});
    return uid;
  }


  /// A fragment was picked up (see `CollectibleSystem.collect`): it is kept, and the last one
  /// opens the finale.
  static found(world, p, c) {
    const sid = gd.str(c["story"]);
    const fid = gd.str(c["type"]);
    if (!gd.has(world.stories, sid)) {
      return;
    }
    const st = world.stories[sid];
    const fresh = !gd.has(st["found"], fid);
    if (fresh) {
      st["found"].push(fid);
    }
    world.emit("fragment_found", {"uid": gd.int(c["uid"]), "story": sid, "fragment": fid, "person": p.uid});
    const total = world.pack.stories[sid]["fragments"].length;
    if (fresh && total >= 3 && st["found"].length === StorySystem.midpoint(total)) {
      world.emit("story_stirred", {"story": sid});
    }
    if (gd.str(st["stage"]) === "open" && gd.is_empty(StorySystem.next_fragment(world, sid))) {
      st["stage"] = "finale";
      const fin = world.pack.stories[sid]["finale"];
      world.emit("story_finale", {"story": sid, "kind": gd.str(fin["kind"])});
      if (gd.str(fin["kind"]) === "scene") {
        EconomySystem.earn(world, gd.int(gd.get(fin, "money", 0)), "story", p.uid);
        const keep = gd.str(gd.get(fin, "keepsake", ""));
        if (keep !== "") {
          world.box[keep] = gd.maxi(1, gd.int(gd.get(world.box, keep, 0)));
          world.collection[keep] = gd.maxi(1, gd.int(gd.get(world.collection, keep, 0)));
        }
        StorySystem._done(world, sid);
      }
    }
  }


  /// How many fragments of `total` make a story stir: half, rounded up.
  static midpoint(total) {
    return Math.trunc((total + 1) / 2);
  }


  /// True while story `sid` waits for its finale to be played out.
  static finale_open(world, sid) {
    return gd.str(gd.get(gd.get(world.stories, sid, {}), "stage", "")) === "finale";
  }


  static _done(world, sid) {
    world.stories[sid]["stage"] = "done";
    world.blessing_illness = StorySystem.illness_factor(world);
    world.emit("story_done", {"story": sid});
  }


  /// Finishes a story whose finale an action completes (offering, dig): pays its `money`.
  static complete(world, sid, p) {
    if (!StorySystem.finale_open(world, sid)) {
      return;
    }
    const money = gd.int(gd.get(world.pack.stories[sid]["finale"], "money", 0));
    EconomySystem.earn(world, money, "story", p.uid);
    StorySystem._done(world, sid);
  }


  /// Player command {story}: takes what the visitor of a "visitor_gift" finale brings.
  static receive_visitor(world, cmd) {
    const sid = gd.str(gd.get(cmd, "story", ""));
    if (!StorySystem.finale_open(world, sid) || gd.str(world.pack.stories[sid]["finale"]["kind"]) !== "visitor_gift") {
      return Commands.fail("no_visitor");
    }
    const fin = world.pack.stories[sid]["finale"];
    EconomySystem.earn(world, gd.int(gd.get(fin, "money", 0)), "story");
    const type = gd.str(gd.get(fin, "object", ""));
    let uid = -1;
    if (type !== "") {
      uid = StorySystem._place_first_fit(world, type, gd.str(gd.get(fin, "room", "")));
    }
    StorySystem._done(world, sid);
    return Commands.success({"object": uid});
  }


  /// Adds `type` for free at the first spot that takes it: `room` first, then the built rooms
  /// in order, row by row. -1 when it fits nowhere.
  static _place_first_fit(world, type, room) {
    const rooms = gd.duplicate(world.rooms_built);
    if (gd.has(world.rooms_built, room)) {
      gd.erase(rooms, room);
      rooms.unshift(room);
    }
    for (const rid of rooms) {
      const r = world.pack.rooms[rid];
      const h = gd.int(r["h"]);
      for (let y = 0; y < h; y++) {
        const w = gd.int(r["w"]);
        for (let x = 0; x < w; x++) {
          const uid = world.add_object(type, gd.str(rid), x, y);
          if (uid >= 0) {
            return uid;
          }
        }
      }
    }
    return -1;
  }


  /// Story ids waiting for their visitor ("visitor_gift" finale), in pack order.
  static visitors(world) {
    const out = [];
    for (const sid of Object.keys(world.pack.stories)) {
      if (StorySystem.finale_open(world, sid) && gd.str(world.pack.stories[sid]["finale"]["kind"]) === "visitor_gift") {
        out.push(sid);
      }
    }
    return out;
  }


  /// The factor on the daily illness chance from the blessings of finished stories.
  static illness_factor(world) {
    let f = 1.0;
    for (const sid of Object.keys(world.stories)) {
      if (gd.str(world.stories[sid]["stage"]) === "done") {
        f *= gd.float(gd.get(gd.get(world.pack.stories[sid]["finale"], "blessing", {}), "illness_factor", 1.0));
      }
    }
    return f;
  }


  /// Marks to draw in the house now: {story, look, room, x, y}. A story's `mark` shows while
  /// it is unlocked and not done (within its `hours`, when given); a "dig" finale's spot shows
  /// while that finale is open.
  static marks(world) {
    const out = [];
    if (gd.is_empty(world.pack.stories)) {
      return out;
    }
    const hour = world.local_hour();
    for (const sid of Object.keys(world.pack.stories)) {
      if (!gd.has(world.stories, sid)) {
        continue;
      }
      const story = world.pack.stories[sid];
      const stage = gd.str(world.stories[sid]["stage"]);
      const m = gd.get(story, "mark", {});
      if (stage !== "done" && !gd.is_empty(m) && gd.has(world.rooms_built, gd.str(m["room"]))) {
        const hours = gd.get(m, "hours", []);
        if (hours.length !== 2 || AutonomySystem._in_hours(hour, hours)) {
          out.push({"story": sid, "look": gd.str(gd.get(m, "look", "")), "room": gd.str(m["room"]),
            "x": gd.int(m["x"]), "y": gd.int(m["y"])});
        }
      }
      const fin = story["finale"];
      if (stage === "finale" && gd.str(fin["kind"]) === "dig") {
        out.push({"story": sid, "look": gd.str(gd.get(fin, "look", "")), "room": gd.str(fin["room"]),
          "x": gd.int(fin["x"]), "y": gd.int(fin["y"]), "dig": true});
      }
    }
    return out;
  }


  /// The action that completes story `sid`, or "".
  static finale_action(pack, sid) {
    for (const id of Object.keys(pack.actions)) {
      if (gd.str(gd.get(pack.actions[id], "completes_story", "")) === sid) {
        return gd.str(id);
      }
    }
    return "";
  }
}
