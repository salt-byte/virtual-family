// 照 game/kernel/sim/meet_way.gd 逐行翻。
// How the player meets an ask (`AskSystem`) or a wish (`WishSystem`), in the kernel's own
// terms, for a view that wants to tell the player what to do. Reads the World only.
// `of(world, entry, p)` gives {way, ...} by the entry's kind:
// - "praise": a praise ({way: "praise"})
// - "hold": any drag of the person ({way: "drag"})
// - "item": using one of `items` on them; `have` the ones in store, `section` the market
//   section the first is sold in
// - "need": a drag to something that raises `need` ({way: "drag_to"}, see `for_need`)
// - "do": `go_out` (some of its actions are outings or happen away from the house:
//   `actions` those), else "drag_to" (`objects` / `uids` where its actions are done), else
//   "pet" (a drag to an animal of the house: `pets` their uids), else "self" (they go on
//   their own)
// - "object" / "room" / "pet": "buy" with `what` (the kind), `id` and the market `section`
// - "married": "proposal" (a match comes by its own proposal); "baby": "wait"
// Anything else: {way: ""}.
import * as gd from './gd.js';
import { MarketSystem } from './market_system.js';
import { AutonomySystem } from './autonomy_system.js';
import { OutingSystem } from './outing_system.js';

const isNull = v => v === null || v === undefined;

export class MeetWay {
  // Object types listed for a need: the best ones, those that raise it at least this share of
  // what the best raises, at most `MAX_TYPES`.
  static SHARE = 0.5;
  static MAX_TYPES = 2;

  static of(world, e, p = null) {
    if (isNull(world) || gd.is_empty(e)) {
      return { way: '' };
    }
    const pack = world.pack;
    switch (gd.str(gd.get(e, 'kind', ''))) {
      case 'praise':
        return { way: 'praise' };
      case 'hold':
        return { way: 'drag' };
      case 'item': {
        const items = gd.has(e, 'items') ? gd.get(e, 'items', []) : [gd.str(gd.get(e, 'item', ''))];
        const have = [];
        for (const id of items) {
          if (gd.int(gd.get(world.inventory, gd.str(id), 0)) > 0) {
            have.push(gd.str(id));
          }
        }
        const first = gd.get(pack.items, !gd.is_empty(items) ? gd.str(items[0]) : '', {});
        return {
          way: 'item', items: items, have: have,
          section: !gd.is_empty(first) ? MarketSystem.section_of(pack, 'item', first) : '',
        };
      }
      case 'need':
        return MeetWay.for_need(world, gd.str(gd.get(e, 'need', '')), p);
      case 'do':
        return MeetWay._do(world, gd.get(e, 'actions', []), p);
      case 'object':
      case 'room':
      case 'pet': {
        const kind = gd.str(e['kind']);
        const id = gd.str(gd.get(e, kind, ''));
        const table = { object: pack.object_types, room: pack.rooms, pet: pack.pets }[kind];
        const entry = gd.get(table, id, {});
        return {
          way: 'buy', what: kind, id: id,
          section: MarketSystem.section_of(pack, kind, gd.isDict(entry) ? entry : {}),
        };
      }
      case 'married':
        return { way: 'proposal' };
      case 'baby':
        return { way: 'wait' };
    }
    return { way: '' };
  }

  // A drag to something that raises need `need` for `p` (null: anyone): {way: "drag_to",
  // need, objects: the object types, best first (see `SHARE`), uids: the objects of those
  // types standing in built rooms now}. A dish's table counts: an action that eats a dish
  // counts for the types the dishes are set out on.
  static for_need(world, need, p = null) {
    const pack = world.pack;
    const stage = !isNull(p) ? p.stage(pack) : '';
    const gain = {};
    for (const aid of Object.keys(pack.actions)) {
      const a = pack.actions[aid];
      const g = gd.float(gd.get(a['needs'], need, 0.0));
      if (g <= 0.0 || !MeetWay._stage_ok(a, stage) || !gd.is_empty(a['work'])) {
        continue;
      }
      const types = [];
      if (gd.str(a['object']) !== '') {
        types.push(gd.str(a['object']));
      } else if (AutonomySystem.target_kind(a) === AutonomySystem.TARGET_DISH) {
        for (const d of a['eats']) {
          for (const t of gd.get(gd.get(pack.dishes, gd.str(d), {}), 'on', [])) {
            types.push(gd.str(t));
          }
        }
      }
      for (const t of types) {
        gain[t] = gd.maxf(gd.float(gd.get(gain, t, 0.0)), g);
      }
    }
    return MeetWay._ranked(world, { way: 'drag_to', need: need }, gain);
  }

  static _do(world, actions, p) {
    const pack = world.pack;
    const stage = !isNull(p) ? p.stage(pack) : '';
    const sent = [];
    const gain = {};
    let to_pet = false;
    for (const aid of actions) {
      const a = gd.get(pack.actions, gd.str(aid), {});
      if (gd.is_empty(a) || !MeetWay._stage_ok(a, stage)) {
        continue;
      }
      if (OutingSystem.sendable(pack, a)) {
        sent.push(gd.str(aid));
      } else if (gd.str(a['object']) !== '') {
        gain[gd.str(a['object'])] = 1.0;
      } else if (AutonomySystem.target_kind(a) === AutonomySystem.TARGET_PET) {
        to_pet = true;
      }
    }
    if (!gd.is_empty(sent)) {
      return { way: 'go_out', actions: sent };
    }
    if (!gd.is_empty(gain)) {
      const out = MeetWay._ranked(world, { way: 'drag_to' }, gain);
      if (!gd.is_empty(out['uids']) || !to_pet) {
        return out;
      }
    }
    if (to_pet) {
      const uids = [];
      for (const pet of world.pets) {
        if (pet.home()) {
          uids.push(pet.uid);
        }
      }
      if (!gd.is_empty(uids)) {
        return { way: 'pet', pets: uids };
      }
    }
    return { way: 'self' };
  }

  // `out` with `objects` (the types of `gain`, best first, within `SHARE` of the best, at most
  // `MAX_TYPES`, those standing in the house before those that do not) and `uids`.
  static _ranked(world, out, gain) {
    const present = {};
    for (const o of world.objects) {
      if (gd.has(gain, gd.str(o.type)) && world.rooms_built.includes(gd.str(o.room))) {
        present[gd.str(o.type)] = true;
      }
    }
    const types = Object.keys(gain);
    gd.gdSort(types, (a, b) => {
      if (gd.has(present, a) !== gd.has(present, b)) {
        return gd.has(present, a);
      }
      if (gd.float(gain[a]) !== gd.float(gain[b])) {
        return gd.float(gain[a]) > gd.float(gain[b]);
      }
      return gd.str(a) < gd.str(b);
    });
    let best = 0.0;
    for (const t of types) {
      best = gd.maxf(best, gd.float(gain[t]));
    }
    const kept = [];
    for (const t of types) {
      if (kept.length < MeetWay.MAX_TYPES && gd.float(gain[t]) >= best * MeetWay.SHARE) {
        kept.push(t);
      }
    }
    const uids = [];
    for (const o of world.objects) {
      if (kept.includes(gd.str(o.type)) && world.rooms_built.includes(gd.str(o.room))) {
        uids.push(gd.int(o.uid));
      }
    }
    out['objects'] = kept;
    out['uids'] = uids;
    return out;
  }

  static _stage_ok(a, stage) {
    const stages = gd.get(a, 'stages', []);
    return stage === '' || gd.is_empty(stages) || gd.has(stages, stage);
  }
}
