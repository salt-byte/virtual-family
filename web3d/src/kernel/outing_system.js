// 照 game/kernel/sim/outing_system.gd 逐行翻。
// Going out. An action with an `outing` takes the person away from the house: they walk out
// to where it happens (its `rooms`, normally the gate), are away for its length, and come
// back with one of `outing.returns` ({item, text}; the item may be left out): picked through
// `world.rng` when there are several, the item goes into the inventory and the text (with
// {name} for the person) is the line for the diary. The action's own `needs` pay as usual.
// People pick an outing on their own like any action, a "do" wish can ask for one, and the
// player can send someone (command go_out).
//
// While away nobody can drag, praise, scold or give anything to that person ("away").
// Events: outing_back {person, action, item, text}.
import * as gd from './gd.js';
import { WeatherSystem } from './weather_system.js';
import { FestivalSystem } from './festival_system.js';
import { AutonomySystem } from './autonomy_system.js';
import { Commands } from './commands.js';
import { PetSystem } from './pet_system.js';

const isNull = v => v === null || v === undefined;

export class OutingSystem {
  static is_outing(a) {
    const o = gd.get(a, 'outing');
    return gd.isDict(o) && !gd.is_empty(o);
  }

  // True while `p` is away on an outing.
  static away(world, p) {
    if (isNull(p) || !p.alive || gd.is_empty(p.current)) {
      return false;
    }
    return OutingSystem.is_outing(gd.get(world.pack.actions, gd.str(p.current['action']), {}));
  }

  // The rooms outings leave from (the gate): dropping someone there is asking them to go out.
  static leaves_from(pack) {
    const out = [];
    for (const id of Object.keys(pack.actions)) {
      const a = pack.actions[id];
      if (OutingSystem.is_outing(a)) {
        for (const r of a['rooms']) {
          if (!gd.has(out, r)) {
            out.push(r);
          }
        }
      }
    }
    return out;
  }

  // Whether the player can send someone to do `a`: an outing, or an action that happens only
  // at places outside the house.
  static sendable(pack, a) {
    return OutingSystem.is_outing(a) || (gd.str(gd.get(a, 'object', '')) === '' && WeatherSystem.place_kind(pack, a) === 2
      && gd.is_empty(gd.get(a, 'work', {})));
  }

  // What `p` could be sent out to do, for a button list: [{action, label, outing, why}] in
  // pack order, over the actions of `p`'s stage that `sendable` accepts; `why` is "" when they
  // can go now, else the reason `go_out` would give.
  static options(world, p) {
    const out = [];
    if (isNull(p)) {
      return out;
    }
    const stage = p.stage(world.pack);
    for (const id of Object.keys(world.pack.actions)) {
      const a = world.pack.actions[id];
      if (!OutingSystem.sendable(world.pack, a) || !gd.has(a['stages'], stage)) {
        continue;
      }
      if (!FestivalSystem.allows(world, a['festivals'])) {
        continue;  // a festival's outing is only offered while the festival is on
      }
      out.push({ action: gd.str(id), label: gd.str(a['label']), outing: OutingSystem.is_outing(a), why: OutingSystem._why(world, p, gd.str(id)) });
    }
    return out;
  }

  // "" when `p` can be sent to do `action_id` now, else why not: no_person / dead / away /
  // no_action / closed (outside its `hours`) or a reason of `AutonomySystem.can_do` (a
  // festival's outing out of its festival: not_festival).
  static _why(world, p, action_id) {
    if (isNull(p)) {
      return 'no_person';
    }
    if (!p.alive) {
      return 'dead';
    }
    if (OutingSystem.away(world, p)) {
      return 'away';
    }
    const a = gd.get(world.pack.actions, action_id, {});
    if (gd.is_empty(a) || !OutingSystem.sendable(world.pack, a)) {
      return 'no_action';
    }
    const hours = a['hours'];
    if (!gd.is_empty(hours) && !AutonomySystem._in_hours(world.local_hour(), hours)) {
      return 'closed';
    }
    return AutonomySystem.can_do(world, p, action_id, -1);
  }

  // Player command {person, action}: `p` drops what they are doing and goes.
  static go_out(world, cmd) {
    const p = world.person(gd.int(gd.get(cmd, 'person', -1)));
    const id = gd.str(gd.get(cmd, 'action', ''));
    const why = OutingSystem._why(world, p, id);
    if (why !== '') {
      return Commands.fail(why);
    }
    AutonomySystem.start(world, p, id, -1);
    return Commands.success({ action: id });
  }

  // `p` is back from the outing `action_id`: what they bring is picked and kept.
  static come_back(world, p, action_id) {
    PetSystem.notice(world, 'back', p);
    const returns = gd.get(world.pack.actions[action_id]['outing'], 'returns', []);
    if (gd.is_empty(returns)) {
      return;
    }
    const r = returns.length === 1 ? returns[0] : world.rng.pick(returns);
    const item = gd.str(gd.get(r, 'item', ''));
    if (item !== '') {
      world.inventory[item] = gd.int(gd.get(world.inventory, item, 0)) + 1;
    }
    world.emit('outing_back', { person: p.uid, action: action_id, item: item, text: gd.str(gd.get(r, 'text', '')) });
  }
}
