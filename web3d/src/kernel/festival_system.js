// 照 game/kernel/sim/festival_system.gd 逐行翻。
// Feast days (a pack's optional festivals.json). A festival is placed one of two ways:
// - on the real calendar: `dates` lists the local dates it begins on ("YYYY-MM-DD", the
//   pack writes out the years it covers) and `days` how many whole local days it lasts
//   (default 1), from local midnight; it needs no seasons;
// - in the game's year: at a fixed stretch of one season, from `from` to `to` as shares of
//   that season (0 its first moment, 1 its end); this needs seasons.
// Either way it is a pure function of the clock (and, for dates, the world's utc_offset).
// While one is on:
// - actions that list it in `festivals` can be done (and only then), and its `boost`
//   multiplies the score of actions whose id, object type or one of whose tags is a key
//   (see `action_factor`; `AutonomySystem` reads the same through `boosts`);
// - wishes that name it (`festival`) can be formed; when it begins, everyone who holds no
//   wish forms one of them with chance `wish_chance` (not while the player is away, not
//   babies, the depressed or those asleep); such a wish ends with the festival, unpenalised;
// - shop items that list it in `festivals` can be bought (and only then).
// Events: festival_started / festival_ended {festival}. A pack without festivals draws no
// randomness here and changes nothing.
import * as gd from './gd.js';
import { WeatherSystem } from './weather_system.js';
import { WishSystem } from './wish_system.js';
import { AutonomySystem } from './autonomy_system.js';

export class FestivalSystem {
  static enabled(pack) {
    if (gd.is_empty(pack.festivals)) {
      return false;
    }
    if (WeatherSystem.enabled(pack)) {
      return true;
    }
    for (const f of Object.values(pack.festivals)) {
      if (!FestivalSystem.dated(f)) {
        return false;
      }
    }
    return true;
  }

  // Whether festival entry `f` sits on the real calendar (it has `dates`).
  static dated(f) {
    return Array.isArray(gd.get(f, 'dates')) && !gd.is_empty(f['dates']);
  }

  // Local seconds since the epoch at the midnight that begins local date "YYYY-MM-DD"
  // (-1 when it is not such a date).
  static date_start(date) {
    const parts = date.split('-');
    if (parts.length !== 3 || !(gd.is_valid_int(parts[0]) && gd.is_valid_int(parts[1]) && gd.is_valid_int(parts[2]))) {
      return -1;
    }
    const m = gd.int(parts[1]);
    const d = gd.int(parts[2]);
    if (m < 1 || m > 12 || d < 1 || d > 31) {
      return -1;
    }
    // Days since 1970-01-01 in the proleptic Gregorian calendar (Hinnant's days_from_civil).
    const y = gd.int(parts[0]) - (m <= 2 ? 1 : 0);
    const era = Math.floor(y / 400.0);
    const yoe = y - era * 400;
    const doy = Math.trunc((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    const doe = yoe * 365 + Math.trunc(yoe / 4) - Math.trunc(yoe / 100) + doy;
    return (era * 146097 + doe - 719468) * 86400;
  }

  // {year: [[start s of the year, end s, id], ...], dates: [[local start s, local end s, id],
  // ...] sorted by start}, built once.
  static _calendar(pack) {
    if (!gd.is_empty(pack.festival_prep) || !FestivalSystem.enabled(pack)) {
      return pack.festival_prep;
    }
    const year_spans = [];
    const date_spans = [];
    const list = WeatherSystem.enabled(pack) ? gd.get(pack.cfg('seasons'), 'list', []) : [];
    const year = gd.float(pack.cfg('hours_per_year')) * 3600.0;
    const len = year / gd.maxi(list.length, 1);
    for (const id of Object.keys(pack.festivals)) {
      const f = pack.festivals[id];
      if (FestivalSystem.dated(f)) {
        const span = gd.maxi(gd.int(gd.get(f, 'days', 1)), 1) * 86400;
        for (const d of f['dates']) {
          const s = FestivalSystem.date_start(gd.str(d));
          if (s >= 0) {
            date_spans.push([s, s + span, gd.str(id)]);
          }
        }
        continue;
      }
      for (let i = 0; i < list.length; i++) {
        if (gd.str(list[i]['id']) === gd.str(gd.get(f, 'season', ''))) {
          year_spans.push([len * (i + gd.float(f['from'])), len * (i + gd.float(f['to'])), gd.str(id)]);
        }
      }
    }
    gd.gdSort(date_spans, (a, b) => a[0] < b[0]);
    pack.festival_prep = { year: year_spans, dates: date_spans };
    return pack.festival_prep;
  }

  // The span [start, end, id] on at unix time `now` with utc offset `offset`, and how far
  // into it the clock is as [span, t] ([] for none).
  static _on(pack, now, offset) {
    const cal = FestivalSystem._calendar(pack);
    if (gd.is_empty(cal)) {
      return [];
    }
    if (!gd.is_empty(cal['dates'])) {
      const local = now + offset;
      for (const c of cal['dates']) {
        if (local < c[0]) {
          break;
        }
        if (local < c[1]) {
          return [c, local];
        }
      }
    }
    if (!gd.is_empty(cal['year'])) {
      const t = gd.fposmod(now, gd.float(pack.cfg('hours_per_year')) * 3600.0);
      for (const c of cal['year']) {
        if (t >= c[0] && t < c[1]) {
          return [c, t];
        }
      }
    }
    return [];
  }

  // The id of the festival on at unix time `now` ("" for none, or without festivals);
  // `offset` is the local utc offset in seconds, which dated festivals go by.
  static id_at(pack, now, offset = 0) {
    const on = FestivalSystem._on(pack, now, offset);
    return !gd.is_empty(on) ? gd.str(on[0][2]) : '';
  }

  // The festival on now, as its pack entry ({} for none).
  static current(world) {
    return gd.get(world.pack.festivals, FestivalSystem.id_at(world.pack, world.now, world.utc_offset), {});
  }

  // Seconds until the festival on now ends (0 when none is on).
  static seconds_left(world) {
    const on = FestivalSystem._on(world.pack, world.now, world.utc_offset);
    return !gd.is_empty(on) ? Math.ceil(on[0][1] - on[1]) : 0;
  }

  // The dated festivals' spans that begin within [from_unix, to_unix) for utc offset
  // `offset`: [{id, start_unix, end_unix}] by start.
  static dates_between(pack, from_unix, to_unix, offset = 0) {
    const out = [];
    const cal = FestivalSystem._calendar(pack);
    if (gd.is_empty(cal)) {
      return out;
    }
    for (const c of cal['dates']) {
      const s = Math.trunc(c[0]) - offset;
      if (s >= from_unix && s < to_unix) {
        out.push({ id: c[2], start_unix: s, end_unix: Math.trunc(c[1]) - offset });
      }
    }
    return out;
  }

  // The festivals placed in the game's year, in the order they come round, from the start of
  // the first season: [{id, start_s, end_s}] with seconds from the year's start (dated
  // festivals are not among them, see `dates_between`).
  static calendar(pack) {
    const out = [];
    const cal = FestivalSystem._calendar(pack);
    if (gd.is_empty(cal)) {
      return out;
    }
    for (const c of cal['year']) {
      out.push({ id: c[2], start_s: Math.trunc(c[0]), end_s: Math.trunc(c[1]) });
    }
    gd.gdSort(out, (a, b) => a.start_s < b.start_s);
    return out;
  }

  // The score factor festival `fest` ("" for none) puts on action `a`: 0 when the action
  // lists `festivals` and `fest` is not among them, else the product of the festival's
  // `boost` entries keyed by the action's id, object type or one of its tags.
  static action_factor(pack, a, fest) {
    const only = gd.get(a, 'festivals', []);
    if (!gd.is_empty(only) && !gd.has(only, fest)) {
      return 0.0;
    }
    if (fest === '') {
      return 1.0;
    }
    const boost = gd.get(gd.get(pack.festivals, fest, {}), 'boost', {});
    if (gd.is_empty(boost)) {
      return 1.0;
    }
    let f = 1.0;
    const keys = [gd.str(a['id']), gd.str(gd.get(a, 'object', ''))];
    keys.push(...gd.get(a, 'tags', []));
    for (const k of keys) {
      if (k !== '' && gd.has(boost, k)) {
        f *= gd.float(boost[k]);
      }
    }
    return f;
  }

  // Festival `fest`'s boost per action of `AutonomySystem._table` (by `Info.idx`), built once
  // per pack and festival; an empty array when it boosts nothing.
  // （PackedFloat64Array → 普通数组）
  static boosts(pack, fest) {
    if (fest === '') {
      return [];
    }
    const cached = gd.get(pack.festival_boosts, fest);
    if (cached !== null) {
      return cached;
    }
    const out = [];
    if (!gd.is_empty(gd.get(gd.get(pack.festivals, fest, {}), 'boost', {}))) {
      for (const i of AutonomySystem._table(pack)) {
        const a = pack.actions[i.id];
        out.push(FestivalSystem.action_factor(pack, a, fest));
      }
    }
    pack.festival_boosts[fest] = out;
    return out;
  }

  // The highest of `boosts(pack, fest)` (at least 1): how far the festival can lift a score
  // past the bounds `AutonomySystem` works out without it.
  static max_boost(pack, fest) {
    const cached = gd.get(pack.festival_boosts, '#' + fest);
    if (cached !== null) {
      return cached;
    }
    let m = 1.0;
    for (const b of FestivalSystem.boosts(pack, fest)) {
      m = gd.maxf(m, b);
    }
    pack.festival_boosts['#' + fest] = m;
    return m;
  }

  // Whether an action, an item or anything else that lists `festivals` can happen now: yes
  // when the list is empty, else only while one of them is on.
  static allows(world, festivals) {
    return gd.is_empty(festivals) || gd.has(festivals, FestivalSystem.id_at(world.pack, world.now, world.utc_offset));
  }

  static step(world, _dt) {
    if (gd.is_empty(world.pack.festivals)) {
      return;
    }
    const id = FestivalSystem.id_at(world.pack, world.now, world.utc_offset);
    if (id === world.festival) {
      return;
    }
    const was = world.festival;
    world.festival = id;
    if (was !== '') {
      WishSystem.end_festival(world, was);
      world.emit('festival_ended', { festival: was });
    }
    if (id !== '') {
      world.emit('festival_started', { festival: id });
      WishSystem.start_festival(world, id);
    }
  }
}
