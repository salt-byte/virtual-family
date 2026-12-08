// 照译自 game/kernel/sim/service_system.gd（逐行，不改逻辑）。
import * as gd from './gd.js';
import { Person } from './person.js';
import { AutonomySystem } from './autonomy_system.js';
import { OutingSystem } from './outing_system.js';
import { Commands } from './commands.js';
import { EconomySystem } from './economy_system.js';
import { FamilySystem } from './family_system.js';
import { MoodSystem } from './mood_system.js';
import { IllnessSystem } from './illness_system.js';
import { MessSystem } from './mess_system.js';
import { DishSystem } from './dish_system.js';

/// Services and upgrades sold at the market (optional services.json). Every entry has a
/// `kind`, a `name` and a `price`; `requires` ({object: type}) keeps it off the counter until
/// the house has such an object. Kinds:
///
/// - "adopt": another person joins the household. Buying it (free) puts candidates on offer
///   the way the first adoption does (`world.candidates`, `FamilySystem.new_candidate`, aged
///   `age` or the pack's `adopt_age`); `adopt {pick}` takes one in and pays `price` +
///   `price_step` x (people adopted this way so far); `reroll` brings a new lot,
///   `dismiss_candidate` sends them all off. Not while
///   `max_people` (0: no limit) are alive. The newcomer takes the household's family name.
/// - "speed": the clock runs `factor` times as fast for `hours` of real time (bought again it
///   adds up, to at most `max_hours` ahead). See `World.sync`: the sim clock runs ahead of
///   the real one by `world.clock_lead`; absences are replayed at the same pace while it
///   lasts, under the same `offline_cap_hours` of game time.
/// - "yield" (once): every action that yields a stock named in `bonus` yields that much more.
/// - "drops" (once): things to pick up (and story fragments) turn up `factor` times as often.
/// - "lottery": a ticket, drawn `draw_hours` of game time later with `world.rng`: the first
///   of `prizes` ([{chance, amount}], each tried in turn on one roll) whose cumulative chance
///   covers the roll wins its amount, else nothing. The winnings are paid when it is drawn; the
///   ticket stays in `world.tickets` until the player opens it (`open_ticket`). At most
///   `max_tickets` wait to be drawn.
/// - "helper": a hired hand for `days` days (bought again it adds up, to at most `max_days`
///   ahead). At each local hour in `hours` while hired, every mess in the house is cleared
///   and, when `cooks` names a dish that may be served and the stock holds what `consumes`
///   asks, that dish is put out.
/// - "doctor": someone who knows medicine comes to a sick member of the family. Bought with
///   `buy_service {service, person}` (without a person, or for one who is not ill, the first
///   sick person at home): `price` is paid at once, `night_price` instead while the local
///   hour is in `night_hours` ([from, to), wrapping past midnight). The visit
///   (`world.doctor` {person, service, phase, at, fee}) is "coming" for `arrive_seconds`,
///   then "examining" for `exam_seconds`; then the illness is named (`doctor_diagnosed` with
///   the illness's `diagnosis` as `line`, or `well_line` when they got better meanwhile),
///   cured, `restores` ({need: amount}) is added, and the visitor leaves (`doctor_left`).
///   When called, the patient starts `patient_action` if they can (lying down to wait).
///   One visit at a time. Nobody visits while the player is away: a visit still on when an
///   absence is replayed is called off and the fee given back (`doctor_cancelled`); so is
///   one whose patient died or went out before the visitor came. `visitor`, `look` and
///   `enters_from` (a room: where the visitor comes in) are for the view.
///
/// world.services_bought: service id -> times bought (adoptions: people taken in).
export class ServiceSystem {
  static KINDS = ["adopt", "speed", "yield", "drops", "lottery", "helper", "doctor"];
  static ONCE = ["yield", "drops"];


  static enabled(pack) {
    return !gd.is_empty(pack.services);
  }


  static times(world, id) {
    return gd.int(gd.get(world.services_bought, id, 0));
  }


  /// What buying service `id` costs now.
  static price(world, id) {
    const sv = gd.get(world.pack.services, id, {});
    if (gd.is_empty(sv)) {
      return 0;
    }
    let p = gd.int(sv["price"]);
    if (gd.str(sv["kind"]) === "adopt") {
      p += gd.int(sv["price_step"]) * ServiceSystem.times(world, id);
    } else if (gd.str(sv["kind"]) === "doctor" && gd.has(sv, "night_price") && ServiceSystem.night(world, sv)) {
      p = gd.int(sv["night_price"]);
    }
    return p;
  }


  /// Whether the local hour is in a doctor service's `night_hours`.
  static night(world, sv) {
    const nh = gd.get(sv, "night_hours", []);
    return nh.length === 2 && AutonomySystem._in_hours(world.local_hour(), nh);
  }


  /// The first service of `kind` in pack order ("" for none).
  static first_of(pack, kind) {
    for (const id of Object.keys(pack.services)) {
      if (gd.str(pack.services[id]["kind"]) === kind) {
        return gd.str(id);
      }
    }
    return "";
  }


  /// Who a doctor would see if called for `uid` now: that person when they are alive, ill and
  /// at home, else the first such person of the family; -1 for nobody.
  static patient(world, uid = -1) {
    const p = world.person(uid);
    if (p != null && p.alive && p.illness !== "" && !OutingSystem.away(world, p)) {
      return uid;
    }
    for (const q of world.people) {
      if (q.alive && q.illness !== "" && !OutingSystem.away(world, q)) {
        return q.uid;
      }
    }
    return -1;
  }


  /// The sim clock as the real clock would show it.
  static real_now(world) {
    return world.now + world._acc - world.clock_lead;
  }


  /// "" when service `id` can be bought now, else why not (see `MarketSystem.catalogue`). For a
  /// doctor `person` is who it would be for (-1: anyone ill).
  static why_not(world, id, person = -1) {
    const sv = gd.get(world.pack.services, id, {});
    if (gd.is_empty(sv)) {
      return "no_service";
    }
    const kind = gd.str(sv["kind"]);
    const req = sv["requires"];
    if (gd.has(req, "object") && !world.objects.some(o => o.type === gd.str(req["object"]))) {
      return "needs_object";
    }
    if (ServiceSystem.ONCE.includes(kind) && ServiceSystem.times(world, id) > 0) {
      return "owned";
    }
    switch (kind) {
      case "adopt": {
        if (!gd.is_empty(world.candidate)) {
          return "pending";
        }
        const cap = gd.int(gd.get(sv, "max_people", 0));
        if (cap > 0 && world.people.filter(p => p.alive).length >= cap) {
          return "full";
        }
        break;
      }
      case "speed": {
        const left = world.speed_until - ServiceSystem.real_now(world);
        if (left + gd.float(sv["hours"]) * 3600.0 > gd.float(gd.get(sv, "max_hours", sv["hours"])) * 3600.0 + 0.5) {
          return "max";
        }
        break;
      }
      case "lottery":
        if (world.tickets.filter(t => gd.int(t.amount) < 0).length >= gd.int(gd.get(sv, "max_tickets", 1))) {
          return "max";
        }
        break;
      case "doctor":
        if (!gd.is_empty(world.doctor)) {
          return "doctor_coming";
        }
        if (ServiceSystem.patient(world, person) < 0) {
          return "nobody_ill";
        }
        break;
      case "helper": {
        const ahead = (world.helper_until - world.now) / 86400.0;   // float 除法
        if (gd.maxf(ahead, 0.0) + gd.float(sv["days"]) > gd.float(gd.get(sv, "max_days", sv["days"])) + 0.0001) {
          return "max";
        }
        break;
      }
    }
    if (world.money < ServiceSystem.price(world, id)) {
      return "no_money";
    }
    return "";
  }


  /// Command {type: "buy_service", service}.
  static buy(world, cmd) {
    const id = gd.str(gd.get(cmd, "service", ""));
    const why = ServiceSystem.why_not(world, id, gd.int(gd.get(cmd, "person", -1)));
    if (why !== "") {
      return Commands.fail(why);
    }
    const sv = world.pack.services[id];
    const kind = gd.str(sv["kind"]);
    if (kind === "adopt") {  // paid when the candidate is taken in
      world.adopt_service = id;
      ServiceSystem._new_candidate(world);
      return Commands.success();
    }
    const fee = ServiceSystem.price(world, id);
    if (!EconomySystem.spend(world, fee)) {
      return Commands.fail("no_money");
    }
    world.services_bought[id] = ServiceSystem.times(world, id) + 1;
    const out = {};
    switch (kind) {
      case "speed": {
        const start = gd.maxf(world.speed_until, Math.ceil(ServiceSystem.real_now(world)));
        world.speed_until = Math.trunc(start) + Math.trunc(gd.float(sv["hours"]) * 3600.0);
        world.speed_factor = gd.float(sv["factor"]);
        out["until"] = world.speed_until;
        break;
      }
      case "lottery": {
        const t = {"id": world.ticket_next, "service": id, "draw_at": world.now + Math.trunc(gd.float(sv["draw_hours"]) * 3600.0), "amount": -1};
        world.ticket_next += 1;
        world.tickets.push(t);
        out["ticket"] = gd.int(t.id);
        break;
      }
      case "helper":
        world.helper_until = gd.maxi(world.helper_until, world.now) + Math.trunc(gd.float(sv["days"]) * 86400.0);
        world.helper_service = id;
        out["until"] = world.helper_until;
        break;
      case "doctor": {
        const uid = ServiceSystem.patient(world, gd.int(gd.get(cmd, "person", -1)));
        world.doctor = {"person": uid, "service": id, "phase": "coming",
          "at": world.now + gd.int(gd.float(gd.get(sv, "arrive_seconds", 0))), "fee": fee};
        ServiceSystem._wait_in_bed(world, sv, world.person(uid));
        world.emit("doctor_called", {"person": uid, "service": id, "at": gd.int(world.doctor["at"]), "fee": fee});
        out["person"] = uid;
        break;
      }
    }
    world.emit("service_bought", {"service": id});
    return Commands.success(out);
  }


  static _new_candidate(world) {
    const sv = world.pack.services[world.adopt_service];
    const age = gd.get(sv, "age", world.pack.cfg("adopt_age"));
    FamilySystem.new_candidate(world, age);
  }


  /// `reroll` while living: a new lot is on offer.
  static reroll_candidate(world) {
    if (gd.is_empty(world.candidate) || !gd.has(world.pack.services, world.adopt_service)) {
      return Commands.fail("no_candidate");
    }
    ServiceSystem._new_candidate(world);
    return Commands.success();
  }


  /// Command {type: "dismiss_candidate"}: the one on offer goes away; nothing is paid.
  static dismiss_candidate(world, _cmd) {
    if (gd.is_empty(world.candidate) || world.phase !== "living") {
      return Commands.fail("no_candidate");
    }
    world.candidate = {};
    world.candidates = [];
    world.adopt_service = "";
    return Commands.success();
  }


  /// `adopt` while living: pays and takes the candidate in.
  static adopt_candidate(world) {
    const id = world.adopt_service;
    if (gd.is_empty(world.candidate) || !gd.has(world.pack.services, id)) {
      return Commands.fail("no_candidate");
    }
    const sv = world.pack.services[id];
    const cap = gd.int(gd.get(sv, "max_people", 0));
    if (cap > 0 && world.people.filter(q => q.alive).length >= cap) {
      return Commands.fail("full");
    }
    if (!EconomySystem.spend(world, ServiceSystem.price(world, id))) {
      return Commands.fail("no_money");
    }
    const p = Person.from_dict(world.candidate);
    let head = null;
    for (const q of world.people) {
      if (q.alive && ["adult", "elder"].includes(q.stage(world.pack))) {
        head = q;
        break;
      }
    }
    if (head != null) {
      p.family = head.family;
      p.generation = head.generation + (["baby", "child"].includes(p.stage(world.pack)) ? 1 : 0);
    }
    world.add_person(p);
    world.candidate = {};
    world.candidates = [];
    world.adopt_service = "";
    world.services_bought[id] = ServiceSystem.times(world, id) + 1;
    MoodSystem.cared(world, p);
    world.emit("adopted", {"person": p.uid, "service": id});
    return Commands.success({"person": p.uid});
  }


  /// Command {type: "open_ticket", ticket}: the player looks at a drawn ticket; it is then put
  /// away. Returns {amount}.
  static open_ticket(world, cmd) {
    const id = gd.int(gd.get(cmd, "ticket", -1));
    for (let i = 0; i < world.tickets.length; i++) {
      const t = world.tickets[i];
      if (gd.int(t.id) !== id) {
        continue;
      }
      if (gd.int(t.amount) < 0) {
        return Commands.fail("not_drawn");
      }
      world.tickets.splice(i, 1);
      return Commands.success({"amount": gd.int(t.amount)});
    }
    return Commands.fail("no_ticket");
  }


  /// How many extra units of `stock` an action that yields it gives (upgrades bought).
  static yield_bonus(world, stock) {
    if (gd.is_empty(world.services_bought)) {
      return 0;
    }
    let n = 0;
    for (const id of Object.keys(world.services_bought)) {
      const sv = gd.get(world.pack.services, id, {});
      if (gd.str(gd.get(sv, "kind", "")) === "yield") {
        n += gd.int(gd.get(gd.get(sv, "bonus", {}), stock, 0));
      }
    }
    return n;
  }


  /// The factor on how often things to pick up turn up (upgrades bought).
  static drop_factor(world) {
    if (gd.is_empty(world.services_bought)) {
      return 1.0;
    }
    let f = 1.0;
    for (const id of Object.keys(world.services_bought)) {
      const sv = gd.get(world.pack.services, id, {});
      if (gd.str(gd.get(sv, "kind", "")) === "drops") {
        f *= gd.float(gd.get(sv, "factor", 1.0));
      }
    }
    return f;
  }


  /// The patient lies down to wait (`patient_action`) when they can.
  static _wait_in_bed(world, sv, p) {
    const pa = gd.str(gd.get(sv, "patient_action", ""));
    if (p == null || pa === "" || (!gd.is_empty(p.current) && gd.str(p.current["action"]) === pa)) {
      return;
    }
    if (AutonomySystem.can_do(world, p, pa, -1) === "") {
      AutonomySystem.start(world, p, pa, -1);
    }
  }


  /// Moves a doctor's visit on (see the "doctor" kind).
  static _doctor_step(world) {
    const d = world.doctor;
    const sv = gd.get(world.pack.services, gd.str(d["service"]), {});
    const p = world.person(gd.int(d["person"]));
    if (world.offline || gd.is_empty(sv)) {
      ServiceSystem._doctor_off(world, "doctor_cancelled");
      return;
    }
    if (world.now < gd.int(d["at"])) {
      return;
    }
    if (p == null || !p.alive || OutingSystem.away(world, p)) {
      ServiceSystem._doctor_off(world, "doctor_cancelled");
      return;
    }
    if (gd.str(d["phase"]) === "coming") {
      d["phase"] = "examining";
      d["at"] = world.now + gd.int(gd.float(gd.get(sv, "exam_seconds", 0)));
      ServiceSystem._wait_in_bed(world, sv, p);
      world.emit("doctor_arrived", {"person": p.uid, "service": gd.str(d["service"])});
      if (world.now < gd.int(d["at"])) {
        return;
      }
    }
    const line = p.illness !== "" ? IllnessSystem.diagnosis(world.pack, p.illness) : gd.str(gd.get(sv, "well_line", ""));
    world.emit("doctor_diagnosed", {"person": p.uid, "service": gd.str(d["service"]), "line": line, "was_ill": p.illness !== ""});
    IllnessSystem.cure(world, p);
    const rs = gd.get(sv, "restores", {});
    for (const n of Object.keys(rs)) {
      if (gd.has(p.needs, n)) {
        p.needs[n] = gd.clampf(gd.float(p.needs[n]) + gd.float(rs[n]), 0.0, 100.0);
      }
    }
    MoodSystem.cared(world, p);
    world.doctor = {};
    world.emit("doctor_left", {"person": p.uid, "service": gd.str(d["service"])});
  }


  /// Calls the visit off and gives the fee back.
  static _doctor_off(world, why) {
    const d = world.doctor;
    world.doctor = {};
    if (gd.int(gd.get(d, "fee", 0)) > 0) {
      world.money += gd.int(d["fee"]);
    }
    world.emit(why, {"person": gd.int(gd.get(d, "person", -1)), "service": gd.str(gd.get(d, "service", "")), "refund": gd.int(gd.get(d, "fee", 0))});
  }


  /// Draws tickets that are due, sends the hired hand round at its hours and moves a doctor's
  /// visit on.
  static step(world, dt) {
    if (!gd.is_empty(world.doctor)) {
      ServiceSystem._doctor_step(world);
    }
    if (!gd.is_empty(world.tickets)) {
      for (const t of world.tickets) {
        if (gd.int(t.amount) < 0 && world.now >= gd.int(t.draw_at)) {
          ServiceSystem._draw(world, t);
        }
      }
    }
    if (world.helper_until > 0 && world.now - Math.trunc(dt) < world.helper_until) {
      const sv = gd.get(world.pack.services, world.helper_service, {});
      if (gd.is_empty(sv)) {
        return;
      }
      const h1 = Math.floor((world.now + world.utc_offset) / 3600.0);
      const h0 = Math.floor((world.now - Math.trunc(dt) + world.utc_offset) / 3600.0);
      if (h1 !== h0 && gd.has(gd.get(sv, "hours", []), gd.posmod(h1, 24))) {
        ServiceSystem._help(world, sv);
      }
      if (world.now >= world.helper_until) {
        world.helper_until = 0;
        world.helper_service = "";
        world.emit("helper_left");
      }
    }
  }


  static _draw(world, t) {
    const sv = gd.get(world.pack.services, gd.str(t.service), {});
    const roll = world.rng.randf();
    let won = 0;
    let acc = 0.0;
    for (const pr of gd.get(sv, "prizes", [])) {
      acc += gd.float(pr["chance"]);
      if (roll < acc) {
        won = gd.int(pr["amount"]);
        break;
      }
    }
    t.amount = won;
    if (won > 0) {
      EconomySystem.earn(world, won, "lottery");
    }
    world.emit("lottery_drawn", {"ticket": gd.int(t.id), "amount": won});
  }


  static _help(world, sv) {
    let cleaned = 0;
    if (gd.bool(gd.get(sv, "cleans", false))) {
      while (!gd.is_empty(world.messes)) {
        MessSystem.clean(world, gd.int(world.messes[0].uid));
        cleaned += 1;
      }
    }
    let cooked = "";
    const dish = gd.str(gd.get(sv, "cooks", ""));
    if (dish !== "" && DishSystem.may_serve(world, dish)) {
      const needs = gd.get(sv, "consumes", {});
      let ok = true;
      for (const s of Object.keys(needs)) {
        if (gd.int(gd.get(world.stock, s, 0)) < gd.int(needs[s])) {
          ok = false;
        }
      }
      if (ok && DishSystem.serve(world, dish) >= 0) {
        for (const s of Object.keys(needs)) {
          world.stock[s] = gd.int(world.stock[s]) - gd.int(needs[s]);
        }
        cooked = dish;
      }
    }
    world.emit("helper_came", {"cleaned": cleaned, "cooked": cooked});
  }
}
