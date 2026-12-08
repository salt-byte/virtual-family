// 照 game/kernel/sim/weather_system.gd 逐行翻。
// Seasons and weather (off while the pack's `seasons` is empty).
//
// The year (`hours_per_year`) is split evenly into the seasons of `seasons.list`, counted
// from the unix epoch, so the season is a pure function of the clock. The weather is rolled
// through `world.rng` once per slot of `seasons.change_min` minutes (the slot is also a pure
// function of the clock): with chance `persist` it stays, else it is drawn from the
// season's `weather` weights. A replayed absence therefore rolls once per slot crossed and
// gives the same weather as playing through it.
//
// What it changes (all pack data):
// - actions: `seasons` / `weather` (only then), `not_wet` (not while the ground is wet),
//   and a score factor: the weather's `outdoor` / `outside` factor for actions done outdoors
//   at home / at a place outside the house (not for work, nor for actions made for that
//   weather), times
//   every `boost` of the season and the weather whose key is the action's id, object type
//   or one of its tags (see `action_factor`);
// - messes: the season's and the weather's `messes` and, while the ground is wet (during a
//   `wet` weather and `dry_hours` after it), `wet_messes`, each as spawns per day; a mess
//   type with `seasons` is gone once the season is not among them;
// - yields: an action's `yields` times the season's `yields` factor for that stock.
import * as gd from './gd.js';
import { MessSystem } from './mess_system.js';

export class WeatherSystem {
  static enabled(pack) {
    const s = pack.cfg('seasons');
    return gd.isDict(s) && !gd.is_empty(s);
  }

  static _cfg(pack) {
    return pack.cfg('seasons');
  }

  // The season entry for the world's clock ({} with seasons off).
  static season_at(pack, now) {
    if (!WeatherSystem.enabled(pack)) {
      return {};
    }
    const list = WeatherSystem._cfg(pack)['list'];
    const year = gd.float(pack.cfg('hours_per_year')) * 3600.0;
    const len = year / list.length;
    const i = Math.trunc(gd.fposmod(now, year) / len);
    return list[gd.clampi(i, 0, list.length - 1)];
  }

  // The weather entry by id ({} for none or unknown).
  static weather_entry(pack, id) {
    if (id === '' || !WeatherSystem.enabled(pack)) {
      return {};
    }
    for (const w of WeatherSystem._cfg(pack)['weather']) {
      if (gd.str(w['id']) === id) {
        return w;
      }
    }
    return {};
  }

  static wet(world) {
    return world.now < world.wet_until;
  }

  // The constants `step` needs, worked out once per pack: {on, year, len, list, change_s,
  // dry_s, wet_rates, rates: "season|weather" -> [[mess type, spawns per second], ...]}.
  static _prep(pack) {
    if (!gd.is_empty(pack.weather_prep)) {
      return pack.weather_prep;
    }
    const on = WeatherSystem.enabled(pack);
    const out = { on: on };
    if (on) {
      const c = WeatherSystem._cfg(pack);
      const list = c['list'];
      out['list'] = list;
      out['year'] = gd.float(pack.cfg('hours_per_year')) * 3600.0;
      out['len'] = gd.float(out['year']) / list.length;
      out['change_s'] = gd.int(c['change_min']) * 60;
      out['dry_s'] = Math.trunc(gd.float(gd.get(c, 'dry_hours', 0.0)) * 3600.0);
      out['wet_rates'] = WeatherSystem._rates(gd.get(c, 'wet_messes', {}));
    }
    pack.weather_prep = out;
    return out;
  }

  // [[type, spawns per second], ...] in key order.
  static _rates(per_day) {
    const out = [];
    for (const t of Object.keys(per_day)) {
      out.push([gd.str(t), gd.float(per_day[t]) / 86400.0]);
    }
    return out;
  }

  static step(world, dt) {
    const prep = WeatherSystem._prep(world.pack);
    if (!prep['on']) {
      return;
    }
    const list = prep['list'];
    const season = list[gd.clampi(Math.trunc(gd.fposmod(world.now, prep['year']) / prep['len']), 0, list.length - 1)];
    const sid = gd.str(season['id']);
    if (sid !== world.season) {
      const first = world.season === '';
      world.season = sid;
      WeatherSystem._melt(world);
      if (!first) {
        world.emit('season_changed', { season: sid });
      }
    }
    const slot = Math.trunc(world.now / gd.int(prep['change_s']));
    if (slot !== world.weather_slot) {
      world.weather_slot = slot;
      WeatherSystem._roll(world, season);
    }
    const key = sid + '|' + world.weather;
    let r = gd.get(prep, key);
    if (r === null) {
      const wx = WeatherSystem.weather_entry(world.pack, world.weather);
      const both = WeatherSystem._rates(gd.get(season, 'messes', {}));
      both.push(...WeatherSystem._rates(gd.get(wx, 'messes', {})));
      r = [gd.bool(gd.get(wx, 'wet', false)), both];
      prep[key] = r;
    }
    if (r[0]) {
      world.wet_until = world.now + gd.int(prep['dry_s']);
    }
    for (const e of r[1]) {
      if (world.rng.chance(gd.float(e[1]) * dt)) {
        MessSystem.spawn(world, e[0]);
      }
    }
    if (world.now < world.wet_until) {
      for (const e of prep['wet_rates']) {
        if (world.rng.chance(gd.float(e[1]) * dt)) {
          MessSystem.spawn(world, e[0]);
        }
      }
    }
  }

  static _roll(world, season) {
    const weights = season['weather'];
    const was = world.weather;
    if (was !== '' && gd.has(weights, was) && world.rng.chance(gd.float(gd.get(WeatherSystem._cfg(world.pack), 'persist', 0.0)))) {
      return;
    }
    const ids = Object.keys(weights);
    const ws = ids.map(k => gd.float(weights[k]));
    world.weather = gd.str(world.rng.weighted_pick(ids, ws));
    if (world.weather !== was) {
      world.emit('weather_changed', { weather: world.weather, season: world.season });
    }
  }

  // Messes of a type tied to other seasons go away (melted snow, rotted leaves); not counted
  // as cleaned.
  static _melt(world) {
    let i = 0;
    while (i < world.messes.length) {
      const seasons = gd.get(gd.get(world.pack.mess_types, world.messes[i].type, {}), 'seasons', []);
      if (Array.isArray(seasons) && !gd.is_empty(seasons) && !gd.has(seasons, world.season)) {
        world.messes.splice(i, 1);
      } else {
        i += 1;
      }
    }
  }

  // The score factor of action `a` now: 0 when it cannot happen in this season / weather /
  // wetness, else the product of the weather's outdoor factor (by `kind`: 0 indoors or
  // anywhere, 1 outdoors at home, 2 at a place outside the house) and the matching boosts.
  // Exactly 1.0 with seasons off.
  static action_factor(world, a, kind) {
    if (!WeatherSystem.enabled(world.pack)) {
      return 1.0;
    }
    const season = WeatherSystem.season_at(world.pack, world.now);
    return WeatherSystem.factor_for(world.pack, a, kind, season, WeatherSystem.weather_entry(world.pack, world.weather), WeatherSystem.wet(world));
  }

  static factor_for(pack, a, kind, season, wx, is_wet) {
    const only_s = gd.get(a, 'seasons', []);
    if (!gd.is_empty(only_s) && !gd.has(only_s, gd.get(season, 'id', ''))) {
      return 0.0;
    }
    const only_w = gd.get(a, 'weather', []);
    if (!gd.is_empty(only_w) && !gd.has(only_w, gd.get(wx, 'id', ''))) {
      return 0.0;
    }
    if (gd.bool(gd.get(a, 'not_wet', false)) && is_wet) {
      return 0.0;
    }
    let f = 1.0;
    const work = gd.get(a, 'work');
    // A livelihood's work goes on whatever the sky does; pastimes give way to the weather.
    if (gd.is_empty(only_w) && (work === null || gd.is_empty(work))) {
      if (kind === 1) {
        f *= gd.float(gd.get(wx, 'outdoor', 1.0));
      } else if (kind === 2) {
        f *= gd.float(gd.get(wx, 'outside', 1.0));
      }
    }
    const keys = [gd.str(a['id']), gd.str(gd.get(a, 'object', ''))];
    keys.push(...gd.get(a, 'tags', []));
    for (const boost of [gd.get(season, 'boost', {}), gd.get(wx, 'boost', {})]) {
      for (const k of keys) {
        if (k !== '' && gd.has(boost, k)) {
          f *= gd.float(boost[k]);
        }
      }
    }
    return f;
  }

  // Where an action happens for the weather: 1 outdoors at home (an outdoor object, or rooms
  // that are all outdoor), 2 at places outside the house (rooms all `outside`), 0 otherwise.
  static place_kind(pack, a) {
    const obj = gd.str(gd.get(a, 'object', ''));
    if (obj !== '') {
      return gd.bool(gd.get(gd.get(pack.object_types, obj, {}), 'outdoor', false)) ? 1 : 0;
    }
    const rooms = gd.get(a, 'rooms', []);
    if (gd.is_empty(rooms)) {
      return 0;
    }
    let all_outside = true;
    for (const r of rooms) {
      const room = gd.get(pack.rooms, r, {});
      if (!gd.bool(gd.get(room, 'outdoor', false))) {
        return 0;
      }
      if (!gd.bool(gd.get(room, 'outside', false))) {
        all_outside = false;
      }
    }
    return all_outside ? 2 : 1;
  }

  // The factor the season puts on what an action `yields` of `stock`.
  static yield_factor(world, stock) {
    if (!WeatherSystem.enabled(world.pack)) {
      return 1.0;
    }
    return gd.float(gd.get(gd.get(WeatherSystem.season_at(world.pack, world.now), 'yields', {}), stock, 1.0));
  }

  // "season|weather|wet" for caches; "" with seasons off.
  static key(world) {
    if (!WeatherSystem.enabled(world.pack)) {
      return '';
    }
    return gd.format('%s|%s|%s', [gd.get(WeatherSystem.season_at(world.pack, world.now), 'id', ''), world.weather, WeatherSystem.wet(world)]);
  }
}
