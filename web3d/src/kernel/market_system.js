// 照 game/kernel/sim/market_system.gd 逐行翻。
// The market: everything the household can buy, grouped into sections, and the used-goods
// stall. Theme-neutral: section ids and names, and which section each thing sits in, come
// from the pack.
//
// Pack config `market` (off while empty):
// - `sections`: [{id, name}] in the order the market shows them.
// - `default`: {item, object, room, pet, service} -> section id for entries whose own
//   `market` field is empty (a kind missing here falls into the first section).
// - `secondhand` (optional): {section, refresh_hours, count, price_factor: [lo, hi], from}.
//   Every `refresh_hours` of game time (a slot) the stall is restocked with `count` distinct
//   things drawn with `world.rng` from the buyable items and furniture of the sections in
//   `from`, each at its price times a factor drawn in [lo, hi] (lo above `sell_back_ratio`,
//   so buying used and selling back never pays). The stall is saved; each listing sells once.
//   Used furniture is set down at the first free spot of a built room that takes it.
//
// Without a `market` config the catalogue still works: one section per kind of goods, with
// the kind as id and name ("items", "objects", "rooms", "pets", "services").
//
// world.secondhand: {slot, list: [{n, kind: "item"|"object", id, price, sold}]}; {} before
// the first restock.
import * as gd from './gd.js';
import { Commands } from './commands.js';
import { PetSystem } from './pet_system.js';
import { LivestockSystem } from './livestock_system.js';
import { ServiceSystem } from './service_system.js';
import { HouseSystem } from './house_system.js';
import { EconomySystem } from './economy_system.js';

export class MarketSystem {
  static KINDS = ['item', 'object', 'room', 'pet', 'service'];
  static PLAIN_SECTIONS = { item: 'items', object: 'objects', room: 'rooms', pet: 'pets', service: 'services' };

  static enabled(pack) {
    const m = pack.cfg('market');
    return gd.isDict(m) && Array.isArray(gd.get(m, 'sections')) && !gd.is_empty(m['sections']);
  }

  static secondhand_cfg(pack) {
    if (!MarketSystem.enabled(pack)) {
      return {};
    }
    const sh = gd.get(pack.cfg('market'), 'secondhand', {});
    return gd.isDict(sh) ? sh : {};
  }

  // The sections in order: [{id, name}].
  static sections(pack) {
    if (MarketSystem.enabled(pack)) {
      const out = [];
      for (const s of pack.cfg('market')['sections']) {
        out.push({ id: gd.str(s['id']), name: gd.str(s['name']) });
      }
      return out;
    }
    const plain = [];
    for (const k of MarketSystem.KINDS) {
      plain.push({ id: MarketSystem.PLAIN_SECTIONS[k], name: MarketSystem.PLAIN_SECTIONS[k] });
    }
    return plain;
  }

  // The section an entry of `kind` (one of KINDS) with this pack entry belongs in.
  static section_of(pack, kind, entry) {
    if (!MarketSystem.enabled(pack)) {
      return MarketSystem.PLAIN_SECTIONS[kind];
    }
    const own = gd.str(gd.get(entry, 'market', ''));
    if (own !== '') {
      return own;
    }
    const d = gd.get(pack.cfg('market'), 'default', {});
    if (gd.has(d, kind)) {
      return gd.str(d[kind]);
    }
    return gd.str(pack.cfg('market')['sections'][0]['id']);
  }

  // Everything for sale, grouped: [{id, name, entries: [entry]}], sections in pack order and
  // entries in pack order within each (used goods last, in their stall order). An entry:
  // {kind, id, name, group, price, why, command}
  // - kind: "item" | "object" | "room" | "pet" | "service" | "secondhand" | "sale"
  // - "sale" is the other way round: an animal at home that would sell (`LivestockSystem`),
  //   under its kind's section; `id` is its uid, `price` what it fetches, `weight` its weight
  // - id: the pack id (for "secondhand", the listing number `n`; `of` and `ref` then name the
  //   kind and pack id of the thing, and `full_price` its new price)
  // - group: the entry's own `category` label ("" for none)
  // - why: "" when it can be bought now, else the reason ("no_money", "not_festival" (goods of a
  //   festival that is not on), "already_built",
  //   "owned", "max", "full", "pending", "needs_object", "no_perch", "too_many_pets", "sold",
  //   "no_space", "no_pen" (its pen is not built), "pen_full")
  // - command: the command that buys it; for "object" it still needs room, x and y (a place
  //   picked by the player), every other one is complete.
  // Sections with nothing in them are left out.
  static catalogue(world) {
    const pack = world.pack;
    const by_section = {};
    for (const s of MarketSystem.sections(pack)) {
      by_section[s.id] = [];
    }
    for (const id of Object.keys(pack.items)) {
      const it = pack.items[id];
      MarketSystem._add(by_section, MarketSystem.section_of(pack, 'item', it), {
        kind: 'item', id: gd.str(id), name: gd.str(it['name']),
        group: gd.str(gd.get(it, 'category', '')), price: gd.int(it['price']),
        why: !Commands.on_sale(world, gd.str(id)) ? 'not_festival' : (world.money >= gd.int(it['price']) ? '' : 'no_money'),
        command: { type: 'buy', item: gd.str(id) },
      });
    }
    for (const id of Object.keys(pack.object_types)) {
      const t = pack.object_types[id];
      if (gd.bool(t['fixed']) || gd.bool(t['keepsake'])) {
        continue;
      }
      MarketSystem._add(by_section, MarketSystem.section_of(pack, 'object', t), {
        kind: 'object', id: gd.str(id), name: gd.str(t['name']),
        group: gd.str(gd.get(t, 'category', '')), price: gd.int(t['price']),
        why: world.money >= gd.int(t['price']) ? '' : 'no_money',
        command: { type: 'place', object_type: gd.str(id) },
      });
    }
    for (const id of Object.keys(pack.rooms)) {
      const r = pack.rooms[id];
      if (gd.bool(r['outside']) || (gd.bool(r['built']) && gd.int(r['build_cost']) === 0)) {
        continue;
      }
      let why = '';
      if (world.rooms_built.includes(gd.str(id))) {
        why = 'already_built';
      } else if (world.money < gd.int(r['build_cost'])) {
        why = 'no_money';
      }
      MarketSystem._add(by_section, MarketSystem.section_of(pack, 'room', r), {
        kind: 'room', id: gd.str(id), name: gd.str(r['name']),
        group: '', price: gd.int(r['build_cost']), why: why,
        command: { type: 'build_room', room: gd.str(id) },
      });
    }
    if (PetSystem.enabled(pack)) {
      for (const kind of Object.keys(pack.pets)) {
        const k = pack.pets[kind];
        if (gd.int(k['price']) <= 0) {
          continue;
        }
        let why = PetSystem.can_take(world, gd.str(kind));
        if (why === '' && world.money < gd.int(k['price'])) {
          why = 'no_money';
        }
        MarketSystem._add(by_section, MarketSystem.section_of(pack, 'pet', k), {
          kind: 'pet', id: gd.str(kind), name: gd.str(k['name']),
          group: '', price: gd.int(k['price']), why: why,
          command: { type: 'buy_pet', kind: gd.str(kind) },
        });
      }
      for (const pet of world.pets) {
        const sale = LivestockSystem.price(world, pet);
        if (sale > 0) {
          MarketSystem._add(by_section, MarketSystem.section_of(pack, 'pet', pack.pets[pet.kind]), {
            kind: 'sale', id: pet.uid,
            name: pet.given, group: '', price: sale, why: '', weight: pet.weight,
            command: { type: 'sell_pet', pet: pet.uid },
          });
        }
      }
    }
    for (const id of Object.keys(pack.services)) {
      const sv = pack.services[id];
      const price = ServiceSystem.price(world, gd.str(id));
      MarketSystem._add(by_section, MarketSystem.section_of(pack, 'service', sv), {
        kind: 'service', id: gd.str(id), name: gd.str(sv['name']),
        group: gd.str(gd.get(sv, 'category', '')), desc: gd.str(gd.get(sv, 'desc', '')), price: price, why: ServiceSystem.why_not(world, gd.str(id)),
        command: { type: 'buy_service', service: gd.str(id) },
      });
    }
    const sh = MarketSystem.secondhand_cfg(pack);
    if (!gd.is_empty(sh)) {
      for (const l of gd.get(world.secondhand, 'list', [])) {
        const src = gd.get(l.kind === 'item' ? pack.items : pack.object_types, l.id, {});
        if (gd.is_empty(src)) {
          continue;
        }
        MarketSystem._add(by_section, gd.str(sh['section']), {
          kind: 'secondhand', id: gd.int(l.n), of: gd.str(l.kind),
          ref: gd.str(l.id), name: gd.str(src['name']), group: gd.str(gd.get(src, 'category', '')),
          price: gd.int(l.price), full_price: gd.int(src['price']), why: MarketSystem._used_why(world, l),
          command: { type: 'buy_secondhand', listing: gd.int(l.n) },
        });
      }
    }
    const out = [];
    for (const s of MarketSystem.sections(pack)) {
      if (!gd.is_empty(by_section[s.id])) {
        out.push({ id: s.id, name: s.name, entries: by_section[s.id] });
      }
    }
    return out;
  }

  static _add(by_section, section, entry) {
    if (gd.has(by_section, section)) {
      by_section[section].push(entry);
    }
  }

  // `now` (game time) when the stall is next restocked; 0 without a stall.
  static secondhand_refresh_at(world) {
    const sh = MarketSystem.secondhand_cfg(world.pack);
    if (gd.is_empty(sh)) {
      return 0;
    }
    const period = MarketSystem._period_s(sh);
    return (Math.floor(world.now / period) + 1) * period;
  }

  static _period_s(sh) {
    return gd.maxi(Math.trunc(gd.float(sh['refresh_hours']) * 3600.0), 60);
  }

  // Restocks the stall when a new slot has begun (also the first time).
  static step(world, _dt) {
    const sh = MarketSystem.secondhand_cfg(world.pack);
    if (gd.is_empty(sh)) {
      return;
    }
    const slot = Math.floor(world.now / MarketSystem._period_s(sh));
    if (gd.int(gd.get(world.secondhand, 'slot', -1)) === slot) {
      return;
    }
    MarketSystem.restock(world, slot);
  }

  // The things the stall draws from: [[kind, id]] in pack order (items, then furniture).
  static _pool(world) {
    const sh = MarketSystem.secondhand_cfg(world.pack);
    const from = gd.get(sh, 'from', []);
    const pool = [];
    for (const id of Object.keys(world.pack.items)) {
      if (gd.has(from, MarketSystem.section_of(world.pack, 'item', world.pack.items[id])) && gd.int(world.pack.items[id]['price']) > 0) {
        pool.push(['item', gd.str(id)]);
      }
    }
    for (const id of Object.keys(world.pack.object_types)) {
      const t = world.pack.object_types[id];
      if (gd.bool(t['fixed']) || gd.bool(t['keepsake']) || gd.int(t['price']) <= 0) {
        continue;
      }
      if (gd.has(from, MarketSystem.section_of(world.pack, 'object', t))) {
        pool.push(['object', gd.str(id)]);
      }
    }
    return pool;
  }

  // Fills the stall for `slot` with fresh used goods drawn with `world.rng`.
  static restock(world, slot) {
    const sh = MarketSystem.secondhand_cfg(world.pack);
    const pool = MarketSystem._pool(world);
    const lo = gd.float(sh['price_factor'][0]);
    const hi = gd.float(sh['price_factor'][1]);
    const list = [];
    let n = gd.int(gd.get(world.secondhand, 'next', 1));
    const cnt = gd.mini(gd.int(sh['count']), pool.length);
    for (let i = 0; i < cnt; i++) {
      const k = world.rng.randi_range(0, pool.length - 1);
      const pick = pool[k];
      pool.splice(k, 1);
      const full = gd.int((pick[0] === 'item' ? world.pack.items : world.pack.object_types)[pick[1]]['price']);
      const f = lo + world.rng.randf() * (hi - lo);
      list.push({ n: n, kind: pick[0], id: pick[1], price: gd.maxi(1, gd.roundi(full * f)), sold: false });
      n += 1;
    }
    world.secondhand = { slot: slot, list: list, next: n };
    world.emit('secondhand_restocked', { count: list.length });
  }

  static _listing(world, n) {
    for (const l of gd.get(world.secondhand, 'list', [])) {
      if (gd.int(l.n) === n) {
        return l;
      }
    }
    return {};
  }

  static _used_why(world, l) {
    if (gd.bool(l.sold)) {
      return 'sold';
    }
    if (world.money < gd.int(l.price)) {
      return 'no_money';
    }
    if (l.kind === 'object' && gd.is_empty(MarketSystem.first_fit(world, gd.str(l.id)))) {
      return 'no_space';
    }
    return '';
  }

  // The first spot where furniture of `type` fits: built rooms in pack order, then row by row.
  // {room, x, y}; {} for nowhere.
  static first_fit(world, type) {
    for (const room of Object.keys(world.pack.rooms)) {
      if (!world.rooms_built.includes(gd.str(room))) {
        continue;
      }
      const r = world.pack.rooms[room];
      const h = gd.int(r['h']);
      const w = gd.int(r['w']);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (HouseSystem.can_place(world, type, gd.str(room), x, y) === '') {
            return { room: gd.str(room), x: x, y: y };
          }
        }
      }
    }
    return {};
  }

  // Command {type: "buy_secondhand", listing}: buys one thing off the stall. An item goes
  // into the household's things (or stock); furniture is set down at `first_fit` (the player
  // can move it later). Returns {uid} for furniture.
  static buy_used(world, cmd) {
    const l = MarketSystem._listing(world, gd.int(gd.get(cmd, 'listing', -1)));
    if (gd.is_empty(l)) {
      return Commands.fail('no_item');
    }
    const why = MarketSystem._used_why(world, l);
    if (why !== '') {
      return Commands.fail(why);
    }
    if (!EconomySystem.spend(world, gd.int(l.price))) {
      return Commands.fail('no_money');
    }
    l.sold = true;
    if (l.kind === 'item') {
      MarketSystem.give_item(world, gd.str(l.id), 1);
      return Commands.success();
    }
    const spot = MarketSystem.first_fit(world, gd.str(l.id));
    const uid = world.add_object(gd.str(l.id), gd.str(spot.room), gd.int(spot.x), gd.int(spot.y));
    return Commands.success({ uid: uid });
  }

  // Adds `qty` of item `id` to what the household holds: its `stock`, or the inventory.
  static give_item(world, id, qty) {
    const stock = world.pack.items[id]['stock'];
    if (gd.is_empty(stock)) {
      world.inventory[id] = gd.int(gd.get(world.inventory, id, 0)) + qty;
    } else {
      for (const s of Object.keys(stock)) {
        world.stock[s] = gd.int(gd.get(world.stock, s, 0)) + gd.int(stock[s]) * qty;
      }
    }
  }
}
