// 照译自 game/kernel/sim/letter_system.gd（逐行，不改逻辑）。
import * as gd from './gd.js';
import { Person } from './person.js';
import { PetSystem } from './pet_system.js';
import { FamilySystem } from './family_system.js';
import { Commands } from './commands.js';
import { EconomySystem } from './economy_system.js';
import { MoodSystem } from './mood_system.js';

// Godot 的 String.format(Dictionary)：按字典顺序逐个把 "{key}" 全部换成 str(value)。
function _format_dict(s, values) {
  let out = s;
  for (const k of Object.keys(values)) out = out.split('{' + k + '}').join(gd.str(values[k]));
  return out;
}

/// Letters to the player (a pack's optional letters.json with its `letters` settings in
/// pack.json; off without them, and then nothing here draws randomness). Things that happen
/// in the house become letters: the kernel watches a few events (`WATCH`), picks a template
/// of the matching kind, fills its {slots} and keeps the finished letter in `world.letters`.
///
/// Kinds and who writes them:
/// - "thanks" (a wish granted), "ask" (a wish for a thing formed), "sad" / "depressed" (a low
///   mood set in), "ill" (fell ill), "took_up" (came of age and took up a livelihood): the
///   person themself
/// - "birth": a parent; "death": the spouse, else a child, a parent, anyone left;
///   "married": the one who was already in the house; "pet_ran" / "pet_back": a child if
///   there is one, else a grown-up
/// - "proposal" (a proposal arrived), "kin" (now and then, `kin_chance_per_day`) and "story"
///   (an old story unlocked, reached its finale or ended; templates name `story` and `on`):
///   someone from outside, named by the template's `from` and `sign`
/// Minor kinds (`MINOR`) come only by their `chance`, at least `min_gap_min` apart and while
/// fewer than `unread_max` letters wait unread; the rest always come.
///
/// A family member's hand is the first of the settings' `hands` that fits them (`stages`,
/// and `tracks` or `likes` when given). A hand with `scribe` cannot write: the letter is
/// taken down by a member who can (grown-ups first) or by `scribe_outside`, and its `sign`
/// may name them as {scribe}. Templates may limit themselves to hands (`hand`), and to facts
/// (`if`: gender, cause, relation, hungry, wish_kind).
///
/// A letter's `choices` hold resolved effects (`EFFECTS`); the player answers with the
/// command `answer_letter` {letter, choice} and marks one read with `read_letter` {letter}.
/// "later" only marks the letter read and keeps it open. Letters written while the player
/// was away are cut to the `offline_max` most important (`trim_new`).
export class LetterSystem {
  /// Kind -> importance (higher survives an absence; see `trim_new`).
  static KINDS = {"death": 100, "birth": 90, "married": 85, "proposal": 80, "took_up": 70,
    "story": 65, "pet_ran": 60, "pet_back": 55, "depressed": 50, "ill": 40, "ask": 30,
    "sad": 25, "kin": 20, "thanks": 10};
  static MINOR = {"thanks": true, "ask": true, "sad": true, "ill": true, "kin": true};
  /// Event types that may turn into letters (`World.emit` queues these).
  static WATCH = {"wish_granted": true, "wish_formed": true, "mood_changed": true, "fell_ill": true,
    "born": true, "person_died": true, "married": true, "took_up": true, "pet_ran_away": true,
    "pet_came_back": true, "proposal_arrived": true, "story_unlocked": true, "story_finale": true,
    "story_done": true};
  static EFFECTS = ["none", "later", "mood", "wish_keep", "wish_drop", "answer_proposal",
    "change_track", "money"];
  static STORY_ON = ["unlocked", "finale", "done"];
  /// Wish kinds a person may write to ask for.
  static ASKABLE = {"item": true, "object": true, "room": true, "pet": true};


  static enabled(pack) {
    const c = pack.cfg("letters");
    return !gd.is_empty(pack.letters) && gd.isDict(c) && !gd.is_empty(c);
  }


  static cfg(pack) {
    const c = pack.cfg("letters");
    return gd.isDict(c) ? c : {};
  }


  static _num(c, key, d) {
    const v = gd.get(c, key, d);
    return typeof v === 'number' ? v : d;
  }


  /// Turns the queued events into letters, and once an hour may bring a letter from kin.
  static step(world, dt) {
    if (gd.is_empty(world._letter_news) && world.now % 3600 >= Math.trunc(dt)) {
      return;
    }
    if (!LetterSystem.enabled(world.pack)) {
      world._letter_news = [];
      return;
    }
    const news = world._letter_news;
    world._letter_news = [];
    if (world.phase !== "living") {
      return;
    }
    for (const e of news) {
      LetterSystem._on_event(world, e);
    }
    if (world.now % 3600 < Math.trunc(dt)) {
      LetterSystem._maybe_kin(world);
    }
  }


  static _on_event(world, e) {
    switch (gd.str(e["type"])) {
      case "wish_granted": {
        const p = world.person(gd.int(e["person"]));
        if (p != null && p.alive) {
          LetterSystem._write(world, "thanks", p, p, {"wish": LetterSystem._wish_text(world, gd.str(e["wish"]))});
        }
        break;
      }
      case "wish_formed": {
        const p = world.person(gd.int(e["person"]));
        const w = gd.get(world.pack.wishes, gd.str(e["wish"]), {});
        if (p != null && p.alive && gd.has(LetterSystem.ASKABLE, gd.str(gd.get(w, "kind", ""))) && LetterSystem._may_minor(world, "ask")) {
          LetterSystem._write(world, "ask", p, p, {"wish": gd.str(w["text"])}, {"wish_kind": gd.str(w["kind"])},
            {"person": p.uid, "wish": gd.str(e["wish"])});
        }
        break;
      }
      case "mood_changed": {
        const p = world.person(gd.int(e["person"]));
        const mood = gd.str(e["mood"]);
        if (p != null && p.alive && ((mood === "sad" && gd.str(e["was"]) === "") || mood === "depressed")) {
          LetterSystem._write(world, mood, p, p, {}, {}, {"person": p.uid});
        }
        break;
      }
      case "fell_ill": {
        const p = world.person(gd.int(e["person"]));
        if (p != null && p.alive) {
          LetterSystem._write(world, "ill", p, p, {}, {}, {"person": p.uid});
        }
        break;
      }
      case "born": {
        const child = world.person(gd.int(e["person"]));
        if (child != null) {
          const parents = [];
          for (const uid of [child.mother, child.father]) {
            const q = world.person(gd.int(uid));
            if (q != null && q.alive) {
              parents.push(q);
            }
          }
          if (!gd.is_empty(parents)) {
            const writer = world.rng.pick(parents);
            LetterSystem._write(world, "birth", writer, child, {"child": child.given}, {"gender": child.gender});
          }
        }
        break;
      }
      case "person_died":
        LetterSystem._on_death(world, world.person(gd.int(e["person"])), gd.str(e["cause"]));
        break;
      case "married": {
        const newcomer = world.person(gd.int(e["person"]));
        if (newcomer != null) {
          const head = world.person(newcomer.spouse);
          const writer = head != null && head.alive ? head : newcomer;
          LetterSystem._write(world, "married", writer, newcomer, {"spouse": newcomer.given,
            "spouse_full": newcomer.family + newcomer.given}, {"gender": newcomer.gender});
        }
        break;
      }
      case "took_up":
        LetterSystem._on_took_up(world, world.person(gd.int(e["person"])));
        break;
      case "pet_ran_away":
      case "pet_came_back":
        LetterSystem._on_pet(world, PetSystem.find(world, gd.int(e["pet"])), gd.str(e["type"]) === "pet_ran_away",
          gd.bool(gd.get(e, "hungry", false)));
        break;
      case "proposal_arrived":
        LetterSystem._on_proposal(world, gd.int(e["id"]));
        break;
      case "story_unlocked":
      case "story_finale":
      case "story_done": {
        let on = gd.str(e["type"]);
        if (on.startsWith("story_")) on = on.slice("story_".length);   // trim_prefix
        LetterSystem._write(world, "story", null, null, {}, {}, {}, gd.str(e["story"]), on);
        break;
      }
    }
  }


  static _wish_text(world, id) {
    return gd.str(gd.get(gd.get(world.pack.wishes, id, {}), "text", ""));
  }


  static _on_death(world, dead, cause) {
    if (dead == null) {
      return;
    }
    let writer = null;
    let relation = "other";
    const sp = world.person(dead.spouse);
    if (sp != null && sp.alive && LetterSystem._can_hold_pen(world, sp)) {
      writer = sp;
      relation = "spouse";
    }
    if (writer == null) {
      for (const q of world.people) {
        if (q.alive && (q.mother === dead.uid || q.father === dead.uid) && LetterSystem._can_hold_pen(world, q)) {
          writer = q;
          relation = "child";
          break;
        }
      }
    }
    if (writer == null) {
      for (const uid of [dead.mother, dead.father]) {
        const q = world.person(gd.int(uid));
        if (q != null && q.alive && LetterSystem._can_hold_pen(world, q)) {
          writer = q;
          relation = "parent";
          break;
        }
      }
    }
    if (writer == null) {
      for (const q of world.people) {
        if (q.alive && LetterSystem._can_hold_pen(world, q)) {
          writer = q;
          break;
        }
      }
    }
    if (writer == null) {
      return;
    }
    LetterSystem._write(world, "death", writer, dead, {"dead": dead.given, "dead_full": dead.family + dead.given,
      "age": gd.str(Math.trunc(dead.age))}, {"cause": cause, "relation": relation, "gender": dead.gender});
  }


  static _on_took_up(world, p) {
    if (p == null || !p.alive || p.track === "") {
      return;
    }
    const others = [];
    for (const lid of Object.keys(world.pack.livelihoods)) {
      if (gd.str(lid) !== p.track) {
        others.push(gd.str(lid));
      }
    }
    const alt = !gd.is_empty(others) ? gd.str(world.rng.pick(others)) : "";
    const slots = {"job": LetterSystem._job(world, p.track), "alt": LetterSystem._job(world, alt)};
    LetterSystem._write(world, "took_up", p, p, slots, {}, {"person": p.uid, "track": p.track, "alt": alt});
  }


  static _job(world, track) {
    return gd.str(gd.get(gd.get(world.pack.livelihoods, track, {}), "name", ""));
  }


  static _on_pet(world, pet, ran, hungry) {
    if (pet == null) {
      return;
    }
    const young = [];
    const grown = [];
    for (const q of world.people) {
      if (q.alive && LetterSystem._can_hold_pen(world, q)) {
        (q.stage(world.pack) === "child" ? young : grown).push(q);
      }
    }
    const pool = !gd.is_empty(young) ? young : grown;
    if (gd.is_empty(pool)) {
      return;
    }
    const writer = world.rng.pick(pool);
    const kind = gd.str(gd.get(gd.get(world.pack.pets, pet.kind, {}), "name", ""));
    LetterSystem._write(world, ran ? "pet_ran" : "pet_back", writer, null, {"pet": pet.given, "pet_kind": kind},
      {"hungry": hungry});
  }


  static _on_proposal(world, id) {
    let pr = {};
    for (const q of world.proposals) {
      if (gd.int(q["id"]) === id) {
        pr = q;
      }
    }
    if (gd.is_empty(pr)) {
      return;
    }
    const match_p = Person.from_dict(pr["person"]);
    let target = world.person(gd.int(gd.get(pr, "for", -1)));
    if (target == null) {
      target = FamilySystem.proposal_target(world);
    }
    const words = gd.get(LetterSystem.cfg(world.pack), "words", {});
    const slots = {"match": match_p.given, "match_full": match_p.family + match_p.given,
      "match_kind": gd.str(gd.get(words, match_p.gender, "")), "age": gd.str(Math.trunc(match_p.age)),
      "savings": gd.str(gd.int(pr["savings"])), "target": target != null ? target.given : ""};
    LetterSystem._write(world, "proposal", null, target, slots, {"gender": match_p.gender}, {"proposal": id});
  }


  static _maybe_kin(world) {
    const chance = LetterSystem._num(LetterSystem.cfg(world.pack), "kin_chance_per_day", 0.0) / 24.0;
    if (chance <= 0.0 || !LetterSystem._may_minor(world, "kin") || !world.rng.chance(chance)) {
      return;
    }
    let head = null;
    for (const q of world.people) {
      if (q.alive && ["adult", "elder"].includes(q.stage(world.pack))) {
        head = q;
        break;
      }
    }
    if (head == null) {
      return;
    }
    LetterSystem._write(world, "kin", null, head, {}, {}, {}, "", "", true);
  }


  /// Whether a minor letter of `kind` may come now (no randomness).
  static _may_minor(world, kind) {
    if (!gd.has(LetterSystem.MINOR, kind)) {
      return true;
    }
    const c = LetterSystem.cfg(world.pack);
    if (world.now - world.letter_minor_at < Math.trunc(LetterSystem._num(c, "min_gap_min", 20.0) * 60.0) && world.letter_minor_at > 0) {
      return false;
    }
    let unread = 0;
    for (const l of world.letters) {
      if (!gd.bool(l["read"])) {
        unread += 1;
      }
    }
    return unread < Math.trunc(LetterSystem._num(c, "unread_max", 3.0));
  }


  /// True when `p` is past the baby stage (babies neither write nor dictate).
  static _can_hold_pen(world, p) {
    return p.age >= world.pack.baby_until();
  }


  /// The first hand in the settings that fits `p` ({} when none does).
  static hand_of(world, p) {
    const stage = p.stage(world.pack);
    for (const h of gd.get(LetterSystem.cfg(world.pack), "hands", [])) {
      const stages = gd.get(h, "stages", []);
      if (!gd.is_empty(stages) && !gd.has(stages, stage)) {
        continue;
      }
      const tracks = gd.get(h, "tracks", []);
      const likes = gd.get(h, "likes", []);
      if (gd.is_empty(tracks) && gd.is_empty(likes)) {
        return h;
      }
      if (gd.has(tracks, p.track) || likes.some(t => gd.has(p.likes, t))) {
        return h;
      }
    }
    return {};
  }


  /// Who writes for `p`: a member who can write (grown-ups before children), else the
  /// settings' `scribe_outside`.
  static _scribe(world, p) {
    let child_pen = "";
    for (const q of world.people) {
      if (q === p || !q.alive || !LetterSystem._can_hold_pen(world, q)) {
        continue;
      }
      const h = LetterSystem.hand_of(world, q);
      if (gd.is_empty(h) || gd.bool(gd.get(h, "scribe", false))) {
        continue;
      }
      if (["adult", "elder"].includes(q.stage(world.pack))) {
        return q.given;
      }
      if (child_pen === "") {
        child_pen = q.given;
      }
    }
    return child_pen !== "" ? child_pen : gd.str(gd.get(LetterSystem.cfg(world.pack), "scribe_outside", ""));
  }


  /// Writes a letter of `kind` from `writer` (null: someone outside) about `subject`, when the
  /// kind may come now and a template fits. `ref` names what its choices act on.
  static _write(world, kind, writer, subject, slots,
      facts = {}, ref = {}, story = "", on = "", checked = false) {
    if (writer != null && !LetterSystem._can_hold_pen(world, writer)) {
      return;
    }
    if (!checked && !LetterSystem._may_minor(world, kind)) {
      return;
    }
    const c = LetterSystem.cfg(world.pack);
    if (gd.has(LetterSystem.MINOR, kind) && !checked) {
      const chance = gd.get(c, "chance", {});
      if (!world.rng.chance(LetterSystem._num(chance, kind, 1.0))) {
        return;
      }
    }
    let hand = {};
    if (writer != null) {
      hand = LetterSystem.hand_of(world, writer);
      if (gd.is_empty(hand)) {
        return;
      }
    }
    const ids = [];
    const weights = [];
    for (const id of Object.keys(world.pack.letters)) {
      const t = world.pack.letters[id];
      if (gd.str(t["kind"]) !== kind || gd.str(t["story"]) !== story || gd.str(t["on"]) !== on) {
        continue;
      }
      const hands = t["hand"];
      if (writer != null && !gd.is_empty(hands) && !gd.has(hands, gd.str(gd.get(hand, "id", "")))) {
        continue;
      }
      let fits = true;
      for (const k of Object.keys(t["if"])) {
        if (gd.str(gd.get(facts, k, "")) !== gd.str(t["if"][k])) {
          fits = false;
          break;
        }
      }
      if (fits) {
        ids.push(id);
        weights.push(gd.float(t["weight"]));
      }
    }
    if (gd.is_empty(ids)) {
      return;
    }
    const pick = ids.length === 1 ? gd.str(ids[0]) : gd.str(world.rng.weighted_pick(ids, weights));
    const t = world.pack.letters[pick];
    const all = gd.duplicate(slots);
    if (writer != null) {
      all["name"] = writer.given;
      all["full"] = writer.family + writer.given;
      if (gd.bool(gd.get(hand, "scribe", false))) {
        all["scribe"] = LetterSystem._scribe(world, writer);
      }
    }
    if (subject != null) {
      all["who"] = subject.given;
      all["who_full"] = subject.family + subject.given;
    }
    const sign = gd.str(t["sign"]) !== "" ? gd.str(t["sign"]) : gd.str(gd.get(hand, "sign", ""));
    const choices = [];
    for (const ch of t["choices"]) {
      const eff = LetterSystem._resolve(ch["effect"], ref, writer, subject);
      if (!gd.is_empty(eff)) {
        choices.push({"label": _format_dict(gd.str(ch["label"]), all), "effect": eff});
      }
    }
    const letter = {"id": world.letter_next, "t": world.now, "kind": kind, "template": gd.str(t["id"]),
      "from": writer != null ? writer.uid : 0, "about": subject != null ? subject.uid : 0,
      "writer": writer != null ? gd.str(gd.get(all, "full", "")) : _format_dict(gd.str(t["from"]), all),
      "hand": gd.str(gd.get(hand, "id", "")), "text": _format_dict(gd.str(t["text"]), all), "sign": _format_dict(sign, all),
      "choices": choices, "answer": -1, "read": false};
    world.letter_next += 1;
    world.letters.push(letter);
    if (gd.has(LetterSystem.MINOR, kind)) {
      world.letter_minor_at = world.now;
    }
    LetterSystem._prune(world);
    world.emit("letter_arrived", {"letter": gd.int(letter["id"]), "kind": kind});
  }


  /// A template choice's effect made concrete ({} when it has nothing to act on).
  static _resolve(effect, ref, writer, subject) {
    const type = gd.str(gd.get(effect, "type", "none"));
    const out = {"type": type};
    switch (type) {
      case "mood": {
        const who = writer != null ? writer : subject;
        if (who == null) {
          return {};
        }
        out["person"] = who.uid;
        out["amount"] = LetterSystem._num(effect, "amount", 0.0);   // float
        break;
      }
      case "wish_keep":
      case "wish_drop":
        if (!gd.has(ref, "wish")) {
          return {};
        }
        out["person"] = gd.int(ref["person"]);
        out["wish"] = gd.str(ref["wish"]);
        out["amount"] = LetterSystem._num(effect, "amount", 0.0);   // float
        if (type === "wish_keep") {
          out["hours"] = LetterSystem._num(effect, "hours", 0.0);   // float
        }
        break;
      case "answer_proposal":
        if (!gd.has(ref, "proposal")) {
          return {};
        }
        out["proposal"] = gd.int(ref["proposal"]);
        out["accept"] = gd.bool(gd.get(effect, "accept", false));
        break;
      case "change_track":
        if (gd.str(gd.get(ref, "alt", "")) === "") {
          return {};
        }
        out["person"] = gd.int(ref["person"]);
        out["from"] = gd.str(ref["track"]);
        out["track"] = gd.str(ref["alt"]);
        break;
      case "money":
        out["amount"] = Math.trunc(LetterSystem._num(effect, "amount", 0.0));
        break;
    }
    return out;
  }


  /// Keeps at most `keep` letters: the oldest read ones go first.
  static _prune(world) {
    const keep = Math.trunc(LetterSystem._num(LetterSystem.cfg(world.pack), "keep", 300.0));
    while (world.letters.length > keep) {
      let gone = 0;
      for (let i = 0; i < world.letters.length; i++) {
        if (gd.bool(world.letters[i]["read"])) {
          gone = i;
          break;
        }
      }
      world.letters.splice(gone, 1);
    }
  }


  /// The letter with this id, or {}.
  static find(world, id) {
    for (const l of world.letters) {
      if (gd.int(l["id"]) === id) {
        return l;
      }
    }
    return {};
  }


  /// How many letters wait unread.
  static unread(world) {
    let n = 0;
    for (const l of world.letters) {
      if (!gd.bool(l["read"])) {
        n += 1;
      }
    }
    return n;
  }


  /// Whether choice `i` of `letter` can still be taken: unanswered, and what it acts on is
  /// still there (the proposal waits, the wish is still held, the person still alive, ...).
  static choice_open(world, letter, i) {
    const choices = gd.get(letter, "choices", []);
    if (gd.int(gd.get(letter, "answer", -1)) >= 0 || i < 0 || i >= choices.length) {
      return false;
    }
    const eff = choices[i]["effect"];
    switch (gd.str(eff["type"])) {
      case "mood": {
        const p = world.person(gd.int(eff["person"]));
        return p != null && p.alive;
      }
      case "wish_keep":
      case "wish_drop": {
        const p = world.person(gd.int(eff["person"]));
        return p != null && p.alive && gd.str(gd.get(p.wish, "id", "")) === gd.str(eff["wish"]);
      }
      case "answer_proposal":
        return world.proposals.some(pr => gd.int(pr["id"]) === gd.int(eff["proposal"]));
      case "change_track": {
        const p = world.person(gd.int(eff["person"]));
        return p != null && p.alive && p.track === gd.str(eff["from"]);
      }
    }
    return true;
  }


  /// True while some choice of `letter` can still be taken.
  static is_open(world, letter) {
    const n = gd.get(letter, "choices", []).length;
    for (let i = 0; i < n; i++) {
      if (LetterSystem.choice_open(world, letter, i)) {
        return true;
      }
    }
    return false;
  }


  /// Command {letter}: marks it read.
  static read(world, cmd) {
    const l = LetterSystem.find(world, gd.int(gd.get(cmd, "letter", -1)));
    if (gd.is_empty(l)) {
      return Commands.fail("no_letter");
    }
    l["read"] = true;
    return Commands.success();
  }


  /// Command {letter, choice}: answers it with that choice and carries out its effect.
  static answer(world, cmd) {
    const l = LetterSystem.find(world, gd.int(gd.get(cmd, "letter", -1)));
    if (gd.is_empty(l)) {
      return Commands.fail("no_letter");
    }
    const i = gd.int(gd.get(cmd, "choice", -1));
    const choices = l["choices"];
    if (i < 0 || i >= choices.length) {
      return Commands.fail("no_choice");
    }
    if (gd.int(l["answer"]) >= 0) {
      return Commands.fail("answered");
    }
    if (!LetterSystem.choice_open(world, l, i)) {
      return Commands.fail("too_late");
    }
    const eff = choices[i]["effect"];
    const p = world.person(gd.int(gd.get(eff, "person", -1)));
    switch (gd.str(eff["type"])) {
      case "later":
        l["read"] = true;
        return Commands.success();
      case "mood":
        LetterSystem._add_mood(world, p, gd.float(eff["amount"]));
        break;
      case "wish_keep":
        p.wish["expires_at"] = gd.int(p.wish["expires_at"]) + Math.trunc(gd.float(eff["hours"]) * 3600.0);
        LetterSystem._add_mood(world, p, gd.float(eff["amount"]));
        break;
      case "wish_drop":
        p.wish_last = gd.str(p.wish["id"]);
        p.wish = {};
        LetterSystem._add_mood(world, p, gd.float(eff["amount"]));
        break;
      case "answer_proposal": {
        const r = world.command({"type": "answer_proposal", "id": gd.int(eff["proposal"]), "accept": gd.bool(eff["accept"])});
        if (!r.ok) {
          return r;
        }
        break;
      }
      case "change_track": {
        const r2 = world.command({"type": "change_track", "person": gd.int(eff["person"]), "track": gd.str(eff["track"])});
        if (!r2.ok) {
          return r2;
        }
        break;
      }
      case "money": {
        const amount = gd.int(eff["amount"]);
        if (amount < 0 && !EconomySystem.spend(world, -amount)) {
          return Commands.fail("no_money");
        }
        EconomySystem.earn(world, amount, "letter");
        break;
      }
    }
    l["answer"] = i;
    l["read"] = true;
    world.emit("letter_answered", {"letter": gd.int(l["id"]), "choice": i});
    return Commands.success();
  }


  /// Moves `p`'s praise need by `amount`; a kind word also counts as attention.
  static _add_mood(world, p, amount) {
    if (p == null || !p.alive) {
      return;
    }
    const need = gd.str(world.pack.cfg("praise_need"));
    if (need !== "" && gd.has(p.needs, need)) {
      p.needs[need] = gd.clampf(gd.float(p.needs[need]) + amount, 0.0, 100.0);
    }
    if (amount > 0.0) {
      MoodSystem.cared(world, p);
    }
  }


  /// After an absence: of the letters numbered `first_id` and up, keeps the `offline_max` most
  /// important (newer first among equals) and returns their ids, most important first.
  static trim_new(world, first_id) {
    if (!LetterSystem.enabled(world.pack)) {
      return [];
    }
    const fresh = world.letters.filter(l => gd.int(l["id"]) >= first_id);
    gd.gdSort(fresh, (a, b) => {
      const pa = gd.int(gd.get(LetterSystem.KINDS, gd.str(a["kind"]), 0));
      const pb = gd.int(gd.get(LetterSystem.KINDS, gd.str(b["kind"]), 0));
      return pa !== pb ? pa > pb : gd.int(a["id"]) > gd.int(b["id"]);
    });
    const cap = Math.trunc(LetterSystem._num(LetterSystem.cfg(world.pack), "offline_max", 5.0));
    const kept = [];
    const drop = {};   // int 键
    for (let k = 0; k < fresh.length; k++) {
      if (k < cap) {
        kept.push(gd.int(fresh[k]["id"]));
      } else {
        drop[gd.int(fresh[k]["id"])] = true;
      }
    }
    if (!gd.is_empty(drop)) {
      const rest = world.letters.filter(l => !gd.has(drop, String(gd.int(l["id"]))));
      world.letters.length = 0;   // assign：原数组原地换内容
      for (const l of rest) world.letters.push(l);
    }
    return kept;
  }
}
