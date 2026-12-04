// 无界面跑测：作息和寻路验收。
//   node tools/simcheck.mjs [--days=3] [--speed=20] [--fps=30] [--old] [--rich] [--json=out.json]
//   --rich 跑富户大院（打开 ?rich），默认跑贫寒农家。富户不在五口人里安排做饭的（life.cook 为空），做饭那项点名 0 人次。
// 打开页面后不靠渲染循环，直接在页面里一帧一帧推进每个人的 update（dt = 1/fps 秒，游戏时间 = dt × speed 分钟），
// 每帧检查：卡住、穿墙、出界、踩进家具、两人重叠；饭点和夜里定时点名；寻路兜底次数从 window.__vfPlan.pathStats 读。
import puppeteer from 'puppeteer-core';

const arg = (k, d) => { const a = process.argv.find(s => s.startsWith(`--${k}`)); return a ? (a.includes('=') ? a.split('=')[1] : true) : d; };
const DAYS = +arg('days', 3), SPEED = +arg('speed', 20), FPS = +arg('fps', 30), OLD = !!arg('old', false), POOR = !!arg('poor', false), JSON_OUT = arg('json', '');

const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: 'new', args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=metal', '--window-size=800,600'] });
const p = await b.newPage();
await p.setViewport({ width: 800, height: 600 });
p.on('pageerror', e => console.log('[pageerror]', e.message));
p.on('console', m => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 300)); });
await p.goto(`http://localhost:5199/${OLD ? '?old' : POOR ? '?poor' : ''}`, { waitUntil: 'load', timeout: 60000 });
await p.waitForFunction(() => window.__vf?.people?.length && window.__vfPlan, { timeout: 30000 });

const report = await p.evaluate(async ({ DAYS, SPEED, FPS }) => {
  const P = window.__vfPlan, vf = window.__vf, people = vf.people;
  const out = { static: {}, run: {} };
  const r2 = v => Math.round(v * 100) / 100;
  const pt = v => `(${r2(v.x)},${r2(v.z)})`;

  // 线段 a→b 有没有跨过一面墙的没开门的地方（墙按中线算）。
  const segCross = (a, b) => {
    for (const w of P.WALLS) {
      const [pa, pb, qa, qb] = w.axis === 'x' ? [a.x, b.x, a.z, b.z] : [a.z, b.z, a.x, b.x];
      if ((pa - w.at) * (pb - w.at) >= 0) continue;
      const t = (w.at - pa) / (pb - pa), q = qa + (qb - qa) * t;
      if (q < w.from || q > w.to) continue;
      if (w.doors.some(([d0, d1]) => q > d0 && q < d1)) continue;
      return w;
    }
    return null;
  };
  const roomAt = v => P.ROOMS.find(r => v.x >= r.x0 && v.x < r.x1 && v.z >= r.z0 && v.z < r.z1)?.id ?? '-';

  // ------------------------------------------------------------------ 静态检查
  const S = out.static;
  S.doors = [];
  for (const w of P.WALLS) for (const [d0, d1] of w.doors) {
    const mid = (d0 + d1) / 2, off = P.CELL / 2;
    const a = w.axis === 'x' ? { x: w.at - off, z: mid } : { x: mid, z: w.at - off };
    const c = w.axis === 'x' ? { x: w.at + off, z: mid } : { x: mid, z: w.at + off };
    const ok = P.isFree(a.x, a.z) && P.isFree(c.x, c.z);
    S.doors.push({ wall: `${w.axis}=${r2(w.at)} ${w.style ?? (w.tall ? 'tall' : 'low')}`, gap: [r2(d0), r2(d1)], width: r2(d1 - d0), sides: [roomAt(a), roomAt(c)], bothSidesFree: ok });
  }
  S.spots = [];
  const start = people[0].pos;
  for (const st of P.STATIONS) st.spots.forEach((s, i) => {
    const issues = [];
    if (!P.isFree(s.approach.x, s.approach.z)) issues.push('approach 落在家具格里');
    const w = segCross(s.approach, s.world); if (w) issues.push(`approach→座位跨墙 ${w.axis}=${r2(w.at)}`);
    if (roomAt(s.approach) !== roomAt(s.world)) issues.push(`approach 在 ${roomAt(s.approach)}，座位在 ${roomAt(s.world)}`);
    const f0 = P.pathStats.fails; P.findPath(start, s.approach);
    if (P.pathStats.fails > f0) issues.push('从出生点走不到');
    S.spots.push({ id: s.id, room: st.room ?? roomAt(s.world), world: pt(s.world), approach: pt(s.approach), issues });
  });
  S.badSpots = S.spots.filter(s => s.issues.length);
  S.stationsBlockingDoors = [];
  for (const d of S.doors) if (!d.bothSidesFree) S.stationsBlockingDoors.push(d);
  P.pathStats.calls = 0; P.pathStats.fails = 0; P.pathStats.fallbacks.length = 0;

  // ------------------------------------------------------------------ 跑
  const R = out.run;
  const dt = 1 / FPS, gameDt = dt * SPEED, total = DAYS * 1440;
  const startClock = Math.ceil(vf.clock / 1440) * 1440 + 6 * 60;   // 从下一天 6:00 开始
  let clock = startClock;
  const last = people.map(q => ({ x: q.pos.x, z: q.pos.z }));
  const still = people.map(() => ({ since: clock, x: 0, z: 0 }));
  const cookChecks = [], stuck = [], walls = [], outside = [], inFurniture = [], overlaps = [], meals = [], nights = [];
  const overlapOn = new Set(), stuckOn = new Set();
  const modeTime = people.map(() => ({})), stationTime = people.map(() => ({})), roomTime = people.map(() => ({}));
  const checks = [];
  for (let d = 0; d < DAYS; d++) {
    const base = startClock - 6 * 60 + d * 1440;
    for (const m of [7 * 60, 12 * 60, 18 * 60 + 30]) checks.push({ at: base + m + 15, kind: 'meal' });
    for (const m of [7 * 60, 12 * 60, 18 * 60 + 30]) checks.push({ at: base + m - 25, kind: "cook" });
    checks.push({ at: base + 22 * 60 + 40, kind: 'night' }, { at: base + 24 * 60 + 3 * 60, kind: 'night' });
  }
  checks.sort((a, b) => a.at - b.at);
  const hhmm = c => { const m = Math.floor(c % 1440); return `D${Math.floor((c - startClock + 360) / 1440) + 1} ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  const STUCK_MIN = 30;   // 不在做事却 30 游戏分钟没挪窝
  let steps = 0;
  while (clock < startClock + total) {
    clock += gameDt; vf.clock = clock;
    for (const q of people) q.update(dt, clock % 1440, gameDt, SPEED);
    steps++;
    people.forEach((q, k) => {
      const a = last[k], c = q.pos, id = q.def.id;
      modeTime[k][q.mode] = (modeTime[k][q.mode] ?? 0) + gameDt;
      if (q.mode === 'act' && q.spot) {
        const t = q.why === 'free' ? q.spot.station.type : q.why;
        stationTime[k][t] = (stationTime[k][t] ?? 0) + gameDt;
      }
      const rm = roomAt(c); roomTime[k][rm] = (roomTime[k][rm] ?? 0) + gameDt;
      const w = segCross(a, c);
      if (w && walls.length < 200) walls.push({ who: id, at: hhmm(clock), mode: q.mode, why: q.why, from: pt(a), to: pt(c), wall: `${w.axis}=${r2(w.at)} [${r2(w.from)},${r2(w.to)}]` });
      if (c.x < 0 || c.z < 0 || c.x > P.W || c.z > P.D) outside.push({ who: id, at: hhmm(clock), pos: pt(c) });
      if (q.mode === 'walk' && !P.isFree(c.x, c.z) && inFurniture.length < 200) inFurniture.push({ who: id, at: hhmm(clock), pos: pt(c), target: q.spot?.id });
      // 卡住：没在做事（act），位置却很久不变
      const s = still[k];
      if (Math.hypot(c.x - s.x, c.z - s.z) > 0.05 || q.mode === 'act') { s.since = clock; s.x = c.x; s.z = c.z; stuckOn.delete(k); }
      else if (clock - s.since > STUCK_MIN && !stuckOn.has(k)) { stuckOn.add(k); stuck.push({ who: id, at: hhmm(clock), pos: pt(c), mode: q.mode, why: q.why, label: q.label, spot: q.spot?.id ?? null }); }
      a.x = c.x; a.z = c.z;
    });
    for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) {
      const A = people[i], B = people[j], key = i * 10 + j;
      const close = Math.hypot(A.pos.x - B.pos.x, A.pos.z - B.pos.z) < 0.3;
      if (close && !overlapOn.has(key)) {
        overlapOn.add(key);
        overlaps.push({ who: [A.def.id, B.def.id], at: hhmm(clock), pos: pt(A.pos), modes: [A.mode, B.mode], spots: [A.spot?.id ?? null, B.spot?.id ?? null], bothSettled: A.mode === 'act' && B.mode === 'act' });
      } else if (!close) overlapOn.delete(key);
    }
    while (checks.length && clock >= checks[0].at) {
      const ck = checks.shift();
      const cooks = Object.keys(window.__vf.people[0].theme.life?.cook ?? {});
      for (const q of people) {
        if (ck.kind === 'cook' && !cooks.includes(q.def.id)) continue;
        const ok = q.mode === 'act' && q.why === ck.kind;
        ({ meal: meals, night: nights, cook: cookChecks })[ck.kind].push({ who: q.def.id, at: hhmm(ck.at), ok, mode: q.mode, why: q.why, label: q.label, pos: pt(q.pos), spot: q.spot?.id ?? null });
      }
    }
    if (steps % 2000 === 0) await new Promise(r => setTimeout(r, 0));
  }
  R.steps = steps; R.gameMinutes = Math.round(total);
  R.pathCalls = P.pathStats.calls; R.pathFails = P.pathStats.fails; R.pathFallbacks = P.pathStats.fallbacks.slice(0, 10).map(f => `${pt(f.from)}→${pt(f.to)}`);
  R.stuck = stuck; R.wallCross = walls; R.outside = outside.slice(0, 20); R.outsideCount = outside.length; R.inFurniture = inFurniture;
  R.overlaps = overlaps;
  R.mealMiss = meals.filter(m => !m.ok); R.mealChecks = meals.length;
  R.cookMiss = cookChecks.filter(m => !m.ok); R.cookChecks = cookChecks.length;
  R.nightMiss = nights.filter(m => !m.ok); R.nightChecks = nights.length;
  const pct = o => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, Math.round(v / total * 1000) / 10 + '%']));
  R.share = people.map((q, k) => ({ who: q.def.id, modes: pct(modeTime[k]), doing: pct(stationTime[k]), rooms: pct(roomTime[k]) }));
  return out;
}, { DAYS, SPEED, FPS });

await b.close();
if (JSON_OUT) (await import('fs')).writeFileSync(JSON_OUT, JSON.stringify(report, null, 1));

const S = report.static, R = report.run;
const line = (t, n) => console.log(`${n ? '✗' : '✓'} ${t}: ${n}`);
console.log(`== 静态 (${OLD ? '?old' : POOR ? 'pack ?poor' : 'pack（富户）'}) ==`);
for (const d of S.doors) console.log(`  门 ${d.wall} ${d.gap.join('–')} 宽 ${d.width}m  ${d.sides.join(' | ')}${d.bothSidesFree ? '' : '  ← 被家具堵'}`);
line('门被家具堵', S.stationsBlockingDoors.length);
line('有问题的 spot', S.badSpots.length);
for (const s of S.badSpots) console.log(`    ${s.id} @${s.world} ap${s.approach}: ${s.issues.join('；')}`);
console.log(`== 跑 ${DAYS} 天 ×${SPEED}（${FPS} 帧/秒，${R.steps} 帧） ==`);
line('寻路兜底（直线）', R.pathFails); if (R.pathFails) console.log('   ', `共 ${R.pathCalls} 次寻路`, R.pathFallbacks.join('  '));
line('卡住 ≥30 分钟', R.stuck.length); for (const s of R.stuck.slice(0, 12)) console.log('   ', JSON.stringify(s));
line('穿墙', R.wallCross.length); for (const s of R.wallCross.slice(0, 12)) console.log('   ', JSON.stringify(s));
line('出界', R.outsideCount);
line('走路踩进家具格', R.inFurniture.length); for (const s of R.inFurniture.slice(0, 8)) console.log('   ', JSON.stringify(s));
const settled = R.overlaps.filter(o => o.bothSettled);
line('两人重叠（<0.3m，次）', R.overlaps.length); console.log(`    其中两人都已坐定/躺定 ${settled.length} 次`); for (const s of R.overlaps.slice(0, 8)) console.log('   ', JSON.stringify(s));
line(`饭点没坐上（共 ${R.mealChecks} 人次）`, R.mealMiss.length); for (const s of R.mealMiss.slice(0, 12)) console.log('   ', JSON.stringify(s));
line(`饭前 25 分钟做饭的人不在灶台（共 ${R.cookChecks} 人次）`, R.cookMiss.length); for (const s of R.cookMiss.slice(0, 6)) console.log('   ', JSON.stringify(s));
line(`夜里没上床（共 ${R.nightChecks} 人次）`, R.nightMiss.length); for (const s of R.nightMiss.slice(0, 12)) console.log('   ', JSON.stringify(s));
console.log('== 时间分布 ==');
for (const s of R.share) console.log(`  ${s.who}  做事: ${JSON.stringify(s.doing)}\n         状态: ${JSON.stringify(s.modes)}\n         地方: ${JSON.stringify(s.rooms)}`);
