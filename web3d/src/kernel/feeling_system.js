// 照 game/kernel/sim/feeling_system.gd 逐行翻。
// What a person feels right now, in a few words for the status bar (the pack's `feelings`
// rules, first match wins). Pure reading: draws no randomness and changes nothing.
import * as gd from './gd.js';
import { ShareSystem } from './share_system.js';

export class FeelingSystem {
  static now(world, p) {
    const rules = world.pack.cfg('feelings');
    if (!Array.isArray(rules) || p === null || p === undefined || !p.alive) {
      return '';
    }
    for (const r of rules) {
      if (gd.isDict(r) && FeelingSystem.holds(world, p, r)) {
        return gd.str(gd.get(r, 'text', ''));
      }
    }
    return '';
  }

  // Whether every condition of `rule` holds for `p` now.
  static holds(world, p, rule) {
    let a = {};
    a = gd.get(world.pack.actions, gd.str(gd.get(p.current, 'action', '')), {});
    if (gd.has(rule, 'doing')) {
      let any = false;
      for (const sort of rule['doing']) {
        if (FeelingSystem._is(world, a, gd.str(sort))) {
          any = true;
          break;
        }
      }
      if (!any) {
        return false;
      }
    }
    if (gd.has(rule, 'actions') && (gd.is_empty(a) || !gd.has(rule['actions'], a['id']))) {
      return false;
    }
    if (gd.has(rule, 'gains')) {
      if (gd.is_empty(a) || gd.float(gd.get(a['needs'], gd.str(rule['gains']), 0.0)) <= 0.0) {
        return false;
      }
    }
    if (gd.has(rule, 'led') && gd.truthy(rule['led']) !== gd.truthy(gd.get(p.current, 'led', false))) {
      return false;
    }
    if (gd.has(rule, 'just')) {
      const within = gd.int(gd.get(rule, 'within_s', 120));
      if (!(gd.has(rule['just'], p.last_action) && world.now - p.last_action_t <= within)) {
        return false;
      }
    }
    if (gd.has(rule, 'need_below')) {
      const nb = rule['need_below'];
      for (const n of Object.keys(nb)) {
        if (gd.float(gd.get(p.needs, n, 100.0)) >= gd.float(nb[n])) {
          return false;
        }
      }
    }
    if (gd.has(rule, 'mood') && p.mood !== gd.str(rule['mood'])) {
      return false;
    }
    if (gd.has(rule, 'sick') && gd.truthy(rule['sick']) !== (p.illness !== '')) {
      return false;
    }
    if (gd.has(rule, 'thanking') && gd.truthy(rule['thanking']) !== p.thanking(world.now)) {
      return false;
    }
    if (gd.has(rule, 'sharing') && gd.truthy(rule['sharing']) !== (ShareSystem.text(world, p) !== '')) {
      return false;
    }
    if (gd.has(rule, 'pregnant') && gd.truthy(rule['pregnant']) !== p.pregnant()) {
      return false;
    }
    if (gd.has(rule, 'wish') && gd.truthy(rule['wish']) !== (!gd.is_empty(p.wish))) {
      return false;
    }
    return true;
  }

  static _is(world, a, sort) {
    if (gd.is_empty(a)) {
      return sort === 'idle';
    }
    switch (sort) {
      case 'work':
        return !gd.is_empty(a['work']);
      case 'eats':
        return !gd.is_empty(gd.get(a, 'eats', []));
      case 'slow':
        return gd.truthy(gd.get(a, 'slow', false));
      case 'cleans':
        return gd.str(a['cleans']) !== '';
      case 'picks':
        return gd.truthy(a['picks']);
      case 'tends':
        return !gd.is_empty(gd.get(a, 'tends', {}));
      case 'pet':
        return !gd.is_empty(gd.get(a, 'pet', {})) && !gd.truthy(gd.get(a['pet'], 'watch', false));
      case 'daily': case 'flavor': case 'trouble':
        return gd.str(gd.get(a, 'kind', '')) === sort;
    }
    return false;
  }

  // The words of `p`'s needs that are a warning now, in pack order.
  static warnings(world, p) {
    const out = [];
    const words = p.status(world.pack);
    for (const nid of Object.keys(world.pack.needs)) {
      if (!gd.has(words, nid) || !gd.has(p.needs, nid)) {
        continue;
      }
      const n = world.pack.needs[nid];
      let line = gd.float(gd.get(n, 'warn_below', -1.0));
      if (line < 0.0) {
        const labels = gd.get(n, 'labels', []);
        line = labels.length >= 2 ? gd.float(labels[labels.length - 2]['below']) : 0.0;
      }
      if (gd.float(p.needs[nid]) < line) {
        out.push(gd.str(words[nid]));
      }
    }
    return out;
  }
}
