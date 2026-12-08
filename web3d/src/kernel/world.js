// 照 game/kernel/sim/world.gd 逐行翻。
// Top-level sim state. Time is fed in from outside: a view calls `sync` with the real clock
// and nothing else; `advance` turns elapsed real seconds into fixed steps of `step_s`
// seconds (the pack's `step_seconds`), each of which runs every system in order.
import * as gd from './gd.js';
import { SimRng } from './sim_rng.js';
import { Offline } from './offline.js';
import { CatchUpJob } from './catch_up_job.js';
import { Commands } from './commands.js';
import { WorldSave } from './world_save.js';
import { LetterSystem } from './letter_system.js';
import { FamilySystem } from './family_system.js';
import { AskSystem } from './ask_system.js';
import { HouseSystem } from './house_system.js';
import { AutonomySystem } from './autonomy_system.js';
import { BirthSystem } from './birth_system.js';
import { WeatherSystem } from './weather_system.js';
import { FestivalSystem } from './festival_system.js';
import { NeedsSystem } from './needs_system.js';
import { IllnessSystem } from './illness_system.js';
import { MessSystem } from './mess_system.js';
import { DishSystem } from './dish_system.js';
import { EconomySystem } from './economy_system.js';
import { CollectibleSystem } from './collectible_system.js';
import { GoalSystem } from './goal_system.js';
import { MoodSystem } from './mood_system.js';
import { WishSystem } from './wish_system.js';
import { StorySystem } from './story_system.js';
import { PetSystem } from './pet_system.js';
import { MarketSystem } from './market_system.js';
import { ServiceSystem } from './service_system.js';

export class World {
  // A `sync` gap longer than this many seconds is treated as an absence (`catch_up`).
  static SYNC_OFFLINE_GAP = 120;
  // Bump when `to_dict` changes shape; `from_dict` refuses any other version.
  static SAVE_VERSION = 1;

  // seed：新开局传 number；读档时 WorldSave 传 BigInt（64 位种子，number 会丢精度）。
  constructor(p, seed) {
    this.pack = null;
    this.rng = null;
    // Seconds per simulation step: the pack's `step_seconds` (a divisor of 60), 60 for an invalid pack.
    this.step_s = 60;
    this.now = 0;
    this.utc_offset = 0;
    // "adopting" | "living" | "over" | "invalid"
    this.phase = 'living';
    this.people = [];
    this.money = 0;
    // True while replaying time the player was away: needs are floored so neglect never kills.
    this.offline = false;
    // Placed objects: {uid, type, room, x, y}.
    this.objects = [];
    // Consumable stock name -> count.
    this.stock = {};
    // Owned items without a `stock` field: item id -> count.
    this.inventory = {};
    // Salary coins paid ahead of schedule per person uid (<= 0), so 24 hourly parts add up.
    // int 键（person uid）：JS 里键是字符串，遍历时要 Number(k)。
    this.income_carry = {};
    // Messes in the house: {uid, type, room, x, y}.
    this.messes = [];
    // Seasons and weather (see `WeatherSystem`).
    this.season = '';
    this.weather = '';
    this.weather_slot = -1;
    this.wet_until = 0;
    // The festival on as of the last step ("" for none; see `FestivalSystem`).
    this.festival = '';
    // The local day the house was last paid for being made clean; -1 for never.
    this.clean_paid_day = -1;
    // Cooked food waiting to be eaten (see `DishSystem`).
    this.dishes = [];
    // The household's animals, the dead and lost among them kept as a record (see `PetSystem`).
    this.pets = [];
    // An animal waiting at the gate to be taken in: {kind, given, age, expires_at}; {} for none.
    this.pet_offer = {};
    // Stock name -> the share of a unit a well-kept pet has saved so far（值是 float）.
    this.pet_saved = {};
    // `now` until which the children miss a pet that ran away or died (0: not).
    this.pet_grief_until = 0;
    // Someone at the gate who would buy an animal: {pet, price, expires_at}; {} for none.
    this.pet_buyer = {};
    // Ids of rooms that exist in the house.
    this.rooms_built = [];
    // Counters that goals read: cured, collected, mess_cleaned, all_clean.
    this.stats = { cured: 0, collected: 0, mess_cleaned: 0, all_clean: 0 };

    // Loose pick-ups outdoors: {uid, type, x, y, expires_at}.
    this.collectibles = [];
    // Collectible type -> how many of it have ever been picked up.
    this.collection = {};
    // Collectible type -> how many of it are kept in the box now.
    this.box = {};
    // Ids of goals already rewarded.
    this.goals_done = [];
    // True once two living people are married.
    this.married = false;
    // The person on offer while adopting, in `Person.to_dict()` shape; {} otherwise.
    this.candidate = {};
    // Everyone on offer while adopting, side by side (`candidate` first). Not saved.
    this.candidates = [];
    // Pending marriage proposals: {id, person: Dictionary, savings, expires_at}.
    this.proposals = [];
    // `now` from which the next proposal may arrive.
    this.next_proposal_at = 0;
    // True after the first proposal was declined in this game (later declines wait longer).
    this.declined_once = false;
    // True once the first adoption happened: only that one sets the starting money.
    this.adopted_once = false;
    // Old stories of the house that have unlocked: story id -> {found: [fragment ids], stage}.
    this.stories = {};
    // The factor on the illness chance from finished stories' blessings (kept by `StorySystem`).
    this.blessing_illness = 1.0;   // float
    // True while some couple could have a child but the beds have no place for one.
    this.birth_blocked = false;
    // Letters to the player, oldest first, the id the next one gets, and `now` of the last minor letter.
    this.letters = [];
    this.letter_next = 1;
    this.letter_minor_at = 0;
    // The market (see `MarketSystem`, `ServiceSystem`).
    this.secondhand = {};
    this.services_bought = {};
    this.tickets = [];
    this.ticket_next = 1;
    this.helper_until = 0;
    this.helper_service = '';
    this.adopt_service = '';
    // A doctor's visit on its way or under way ({} for none).
    this.doctor = {};
    // A faster clock (see `ServiceSystem` "speed").
    this.speed_until = 0;
    this.speed_factor = 1.0;   // float
    this.clock_lead = 0;

    // The living babies as of `_babies_t` (see `babies`); not saved.
    this._babies = [];
    // `AutonomySystem._world_key`'s cache; not saved.
    this._flags_ctx = [];
    // `AutonomySystem._objects_by_type`'s cache; not saved.
    this._by_type_ctx = [];
    // `GoalSystem._owned`'s cache; not saved.
    this._owned_ctx = [];
    // `GoalSystem.step`'s cache; not saved.
    this._goals_open = [];
    this._babies_t = -1;
    // `PetSystem.home_key` and `PetSystem.room_now` as of [now, pets size]; not saved.
    this._pet_cache = [-1, -1, '', {}];
    this._built = {};
    this._built_n = -1;
    this._built_src = [];
    this._acc = 0.0;   // float
    this._next_uid = 1;
    this._events = [];
    // Events that may become letters, waiting for `LetterSystem.step`; not saved.
    this._letter_news = [];
    this._letter_watch = {};

    // ---- _init(p, seed)
    this.pack = p;
    this.rng = new SimRng(seed);
    if (!p.is_valid()) {
      this.phase = 'invalid';  // silent on purpose: the reasons stay readable in pack.errors
      return;
    }
    this.step_s = gd.int(p.cfg('step_seconds'));
    this.money = gd.int(p.cfg('start_money'));
    for (const id of Object.keys(p.rooms)) {
      if (gd.bool(gd.get(p.rooms[id], 'built', false))) this.rooms_built.push(gd.str(id));
    }
    this.phase = 'adopting';
    if (LetterSystem.enabled(p)) this._letter_watch = LetterSystem.WATCH;
    FamilySystem.new_candidate(this);
  }

  // The one entry point a view needs for time; see world.gd for the full contract.
  sync(unix, offset) {
    const job = this.begin_sync(unix, offset);
    if (job === null) return Offline.zero_summary(this);
    job.run(-1);
    return job.finish();
  }

  // `sync` in two halves, for a view that must not stall on a long absence.
  begin_sync(unix, offset) {
    this.utc_offset = offset;
    const clock = this.now + this._acc - this.clock_lead;   // float
    if (unix <= clock) return null;
    if (this.phase === 'adopting' || this.now === 0) {
      this.now = unix + this.clock_lead;
      this._acc = 0.0;
      return null;
    }
    let gap = unix - clock;   // float
    const away = gap > World.SYNC_OFFLINE_GAP;  // judged on real time
    // While the clock runs fast, game time gains on real time.
    if (this.speed_until > 0 && clock < this.speed_until) {
      const extra = gd.roundi((gd.minf(unix, this.speed_until) - clock) * (this.speed_factor - 1.0));
      this.clock_lead += extra;
      gap += extra;
    }
    if (away) {
      const job = new CatchUpJob(this, gap);
      job.snap_unix = unix;
      return job;
    }
    this.advance(gap);
    this.snap_clock(unix);
    return null;
  }

  // After a sync: when the sim clock is not at `unix` plus `clock_lead`, puts it there.
  snap_clock(unix) {
    if (this.now + this._acc !== unix + this.clock_lead) {
      this.now = unix + this.clock_lead;
      this._acc = 0.0;
    }
  }

  // Test / setup only: sets the clock directly. Views use `sync`.
  set_time(unix, offset) {
    this.utc_offset = offset;
    if (unix < this.now && this.phase === 'living' && this.people.length > 0) return;
    this.now = unix;
  }

  // `rooms_built` as a set (room id -> true), rebuilt only when rooms are added.
  built_set() {
    if (this._built_n !== this.rooms_built.length || this._built_src !== this.rooms_built) {
      this._built_src = this.rooms_built;
      this._built = {};
      for (const r of this.rooms_built) this._built[r] = true;
      this._built_n = this.rooms_built.length;
    }
    return this._built;
  }

  // The people in the baby stage, worked out once per step.
  babies() {
    if (this._babies_t !== this.now) {
      this._babies_t = this.now;
      this._babies = [];
      const until = this.pack.baby_until();
      for (const p of this.people) {
        if (p.alive && p.age < until) this._babies.push(p);
      }
    }
    return this._babies;
  }

  // Local hour of day as 0..24 (float).
  local_hour() {
    return gd.posmod(this.now + this.utc_offset, 86400) / 3600.0;
  }

  advance(seconds) {
    if (this.queue_time(seconds)) this.run_steps(-1);
  }

  // Adds `seconds` to the time still to simulate without running it (`run_steps` does).
  queue_time(seconds) {
    if (this.phase !== 'living' || seconds <= 0.0) return false;
    this._acc += seconds;
    return true;
  }

  // Runs up to `max_steps` (all when negative) of the queued steps; true when none are left.
  run_steps(max_steps) {
    let n = 0;
    while (this._acc >= this.step_s && this.phase !== 'over') {
      if (max_steps >= 0 && n >= max_steps) return false;
      this._acc -= this.step_s;
      this._step();
      n += 1;
    }
    return true;
  }

  // Replays the time the player was away (capped) and returns the summary; see `Offline`.
  catch_up(elapsed_seconds) {
    return Offline.catch_up(this, elapsed_seconds);
  }

  // Runs a player command. Always returns {ok, error}; handlers live in `Commands.handlers`.
  command(cmd) {
    if (this.phase === 'invalid') return Commands.fail('not_running');
    const type = gd.str(gd.get(cmd, 'type', ''));
    const handler = gd.get(Commands.handlers, type, null);
    if (handler === null || handler === undefined) return Commands.fail('unknown_command');
    switch (this.phase) {
      case 'adopting':
        if (type !== 'adopt' && type !== 'reroll') return Commands.fail('not_running');
        break;
      case 'over':
        if (type !== 'reroll') return Commands.fail('not_running');
        break;
      default:
        // While living, only a candidate offered by a service can be taken in or swapped.
        if ((type === 'adopt' || type === 'reroll') && gd.is_empty(this.candidate)) return Commands.fail('not_adopting');
    }
    const result = handler(this, cmd);
    if (result.ok) AskSystem.on_command(this, type, cmd);
    return result;
  }

  emit(type, data = {}) {
    const e = { type: type, t: this.now };
    gd.merge(e, data);
    this._events.push(e);
    if (gd.has(this._letter_watch, type)) this._letter_news.push(e);
  }

  // Puts `events` back at the front of the queue, ahead of anything queued since.
  requeue_events(events) {
    this._events = events.concat(this._events);
  }

  drain_events() {
    const out = this._events;
    this._events = [];
    return out;
  }

  person(uid) {
    for (const p of this.people) {
      if (p.uid === uid) return p;
    }
    return null;
  }

  add_person(p) {
    p.uid = this.next_uid();
    this.people.push(p);
  }

  // Adds an object with the next uid and returns it; -1 when `HouseSystem.can_place` rejects the spot.
  add_object(type, room, x, y) {
    if (HouseSystem.can_place(this, type, room, x, y) !== '') return -1;
    const uid = this.next_uid();
    this.objects.push({ uid: uid, type: type, room: room, x: x, y: y });
    return uid;
  }

  // One world-wide uid counter: people, objects, messes (and later collectibles) never collide.
  next_uid() {
    const uid = this._next_uid;
    this._next_uid += 1;
    return uid;
  }

  // The object with this uid, or {} when missing.
  object(uid) {
    for (const o of this.objects) {
      if (o.uid === uid) return o;
    }
    return {};
  }

  // Marks a person dead, and ends the game when nobody is left.
  kill_person(p, cause) {
    if (!p.alive) return;
    AutonomySystem.cancel(this, p);
    p.alive = false;
    this.emit('person_died', { person: p.uid, cause: cause });
    BirthSystem.on_death(this, p);
    if (this.phase === 'living' && !this.people.some(q => q.alive)) {
      this.phase = 'over';
      this.emit('game_over');
    }
  }

  _step() {
    this.now += this.step_s;
    this._run_systems(this.step_s);   // float(step_s)
  }

  // Every per-step system, in the fixed order they must run.
  _run_systems(dt) {
    WeatherSystem.step(this, dt);
    FestivalSystem.step(this, dt);
    NeedsSystem.step(this, dt);
    IllnessSystem.step(this, dt);
    MessSystem.step(this, dt);
    DishSystem.step(this, dt);
    AutonomySystem.step(this, dt);
    EconomySystem.step(this, dt);
    CollectibleSystem.step(this, dt);
    FamilySystem.step(this, dt);
    BirthSystem.step(this, dt);
    GoalSystem.step(this, dt);
    MoodSystem.step(this, dt);
    WishSystem.step(this, dt);
    AskSystem.step(this, dt);
    StorySystem.step(this, dt);
    PetSystem.step(this, dt);  // its hourly look for a stray draws after everything but letters
    LetterSystem.step(this, dt);  // turns this step's news into letters
    MarketSystem.step(this, dt);  // last two: draw only in packs with a market or services
    ServiceSystem.step(this, dt);
  }

  // Everything that decides what happens next, as plain JSON-safe data; see `WorldSave`.
  to_dict() {
    return WorldSave.to_dict(this);
  }

  // Rebuilds a world from `to_dict` output (also after a JSON round trip); null when the
  // data does not fit this pack. See `WorldSave.from_dict`.
  static from_dict(p, saved) {
    return WorldSave.from_dict(p, saved);
  }
}
