// What each person does: sleep at night, eat together at mealtimes, the cook cooks before
// meals, and in between each picks something they like from whatever spot is free.
import { STATIONS, spotsOf, findPath, isFree, crossesWall, groundY } from './plan.js';
import { Player, actionSet } from './actions.js';

const MEALS = [[7 * 60, 40], [12 * 60, 40], [18 * 60 + 30, 50]];
const NIGHT = [22 * 60, 6 * 60 + 30];
const COOK = 50;      // 饭前在灶台上忙多少分钟
const WALK = 1.35;    // 走路速度：每游戏分钟走几米（×1 时一秒一游戏分钟）；快进时人跟着快走，作息不随倍速变
const LIKES = {
  father: { sofa: 3, armchair: 2, pool: 2, lounger: 2, basin: 0.5, tub: 0.5 },
  mother: { sofa: 2, island: 1.5, lounger: 2, pool: 1, tub: 1, armchair: 1 },
  grandpa: { armchair: 3, lounger: 3, sofa: 2, pool: 1.5 },
  grandma: { sofa: 2, island: 2, armchair: 2, lounger: 1, basin: 0.5 },
  child: { desk: 3, pool: 3, sofa: 2, smallbed: 0.4 },
};
const BEDS = () => {
  const beds = spotsOf('bed');
  return { father: beds[0], mother: beds[1], grandpa: beds[2], grandma: beds[3], child: spotsOf('smallbed')[0] };
};

const inMeal = m => MEALS.find(([s, len]) => m >= s && m < s + len);
const isNight = m => m >= NIGHT[0] || m < NIGHT[1];

export class Person {
  constructor(fig, def, theme, index) {
    Object.assign(this, { fig, def, theme, index });
    const sp = theme.spawn ?? { x: 4, z: 8.8 };
    // 出生点一家人排开站；排到墙那边或家具里的就站回出生点旁边（旧布局里娘出生在隔壁屋）。
    const off = [[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [1.2, 1.2]][index % 5];
    this.pos = { x: sp.x + off[0], z: sp.z + off[1] };
    if (!isFree(this.pos.x, this.pos.z) || crossesWall(sp, this.pos)) this.pos = { x: sp.x + index * 0.1, z: sp.z };
    this.face = 0;
    this.mode = 'idle'; this.path = []; this.spot = null; this.pose = 'stand';
    this.ph = Math.random() * 10; this.label = '发呆'; this.left = 0; this.total = 1; this.why = null;
    this.wait = Math.random() * 2;
    this.player = new Player(index * 0.37 + 0.11);   // 做事时的动作（actions.js）
  }

  // The activity this person ought to be doing at clock minute m: {spot, why}.
  // 饭、睡、做饭都按「走过去要多久」提前动身，到点时已经坐下/躺下；做饭的人留出走回饭桌的时间。
  want(m) {
    const id = this.def.id, day = m % 1440;
    const life = this.theme.life;   // 主题自己定作息时用它（农家院），否则用原来那座房子的
    const lead = spot => 1 + Math.hypot(spot.approach.x - this.pos.x, spot.approach.z - this.pos.z) * 1.25 / WALK;
    const until = t => ((t - day) % 1440 + 1440) % 1440;   // 离 t 点还有几分钟
    const seat = life ? life.seat(this.index) : spotsOf('dining')[this.index];
    for (const [s, len] of MEALS) {
      if (!seat) break;
      if (day >= s && day < s + len) return { spot: seat, why: 'meal' };
      const u = until(s);
      if ((this.why === 'meal' && u <= 150) || u <= lead(seat)) return { spot: seat, why: 'meal' };
    }
    const cookAt = life ? life.cook[id] : { mother: 'counter', grandma: 'island' }[id];
    const stove = cookAt && spotsOf(cookAt)[0];
    if (stove) for (const [s] of MEALS) {
      const u = until(s);
      if (u > 0 && (u <= COOK || (this.why === 'cook' && u <= COOK + 120) || u <= COOK + lead(stove))) return { spot: stove, why: 'cook' };
    }
    // 洗澡：主题给了澡盆和时段的，到点去洗（饭、做饭优先）；照样按路程提前动身。
    const bath = life?.bath?.(id);
    if (bath?.spot) {
      const [t, len] = bath.when;
      if ((day >= t && day < t + len) || (until(t) > 0 && until(t) <= lead(bath.spot))) return { spot: bath.spot, why: 'bath' };
    }
    const bed = life ? life.bed(id, this.index) : BEDS()[id];
    if (bed && (isNight(day) || until(NIGHT[0]) <= lead(bed))) return { spot: bed, why: 'night' };
    return null;
  }

  pickFree() {
    const likes = (this.theme.life?.likes ?? LIKES)[this.def.id] ?? {};
    const opts = [];
    for (const st of STATIONS) for (const s of st.spots) {
      const w = likes[st.type];
      if (w && !s.taken) opts.push([s, w]);
    }
    let r = Math.random() * opts.reduce((a, [, w]) => a + w, 0);
    for (const [s, w] of opts) if ((r -= w) <= 0) return s;
    return null;
  }

  go(spot, why, minutes) {
    if (this.spot) this.spot.taken = null;
    this.spot = spot; spot.taken = this; this.why = why;
    this.target = this.where(spot);
    this.path = findPath(this.pos, spot.approach);
    this.mode = 'walk'; this.pose = 'stand';
    this.left = this.total = minutes;
    const type = spot.station.type;
    const go = this.theme.acts.goto;
    this.label = go?.[why !== 'free' ? why : type] ?? go?.[type] ?? ('走去' + (this.theme.acts[type] || '').replace(/^(在|窝在|坐在|躺着)/, '').slice(0, 6));
  }

  // Where and how the person ends up at a spot (the pool is a swim, or feeding fish at its edge).
  where(spot) {
    const type = spot.station.type;
    if (type === 'pool' && this.theme.poolPose === 'feed') return { ...spot.edgeWorld, y: 0, pose: 'feed' };
    return { ...spot.world, pose: spot.pose };
  }

  update(dt, clock, gameDt, speed) {
    const want = this.want(clock);
    // 已经在要去的那个位置上（比如孩子正坐在矮凳上歇脚，到饭点那就是他的座位）：换个由头就行。
    if (want && want.spot === this.spot && this.why !== want.why) { this.why = want.why; if (this.mode === 'act') this.label = this.actLabel(); }
    const busyWith = this.why;
    // Interrupt: night, a meal, cooking time start; or the thing we want changed.
    if (want && (this.mode === 'idle' || (want.spot !== this.spot && busyWith !== want.why))) {
      if (this.mode === 'act' || this.mode === 'enter') this.leave();
      else if (this.mode === 'idle' || this.mode === 'walk') {
        if (want.spot.taken && want.spot.taken !== this) want.spot.taken.leave(true);
        this.go(want.spot, want.why, 9999);
      }
    }
    if (!want && ['night', 'meal', 'cook', 'bath'].includes(this.why) && (this.mode === 'act' || this.mode === 'walk')) this.leave();

    const walkSp = WALK * Math.max(1, speed);                       // 米/真秒
    const legSp = 1.35 * Math.min(3, Math.max(1, speed ** 0.5));    // 迈腿快慢只到 3 倍，不然腿抡成风车
    const slide = 2.2 * Math.max(1, speed ** 0.5);                  // 坐下/躺下/起身的快慢
    switch (this.mode) {
      case 'idle': {
        this.label = '发呆'; this.pose = 'stand';
        this.wait -= dt * Math.max(1, speed ** 0.5);
        if (this.wait <= 0) {
          const s = this.pickFree();
          if (s) this.go(s, 'free', 40 + Math.random() * 90);
          this.wait = 1.5 + Math.random() * 2;
        }
        break;
      }
      case 'walk': {
        const p = this.path[0];
        if (!p) { this.mode = 'enter'; this.t = 0; this.from = { ...this.pos, face: this.face }; break; }
        const dx = p.x - this.pos.x, dz = p.z - this.pos.z, d = Math.hypot(dx, dz);
        const step = walkSp * dt;
        if (d <= step) { this.pos.x = p.x; this.pos.z = p.z; this.path.shift(); }
        else { this.pos.x += (dx / d) * step; this.pos.z += (dz / d) * step; this.turnTo(Math.atan2(dx, dz), dt); }
        this.ph += dt * legSp * 5.5;
        break;
      }
      case 'enter': {      // slide from where we stand onto the seat / into the bed, over half a second
        this.t += dt * slide;
        const k = Math.min(1, this.t), e = k * k * (3 - 2 * k);
        const tg = this.target;
        this.pos.x = this.from.x + (tg.x - this.from.x) * e; this.pos.z = this.from.z + (tg.z - this.from.z) * e;
        this.face = lerpAngle(this.from.face, tg.face, e);
        // 上床：先站着挪到床边，过了一半才躺下、身子抬到床面高。原来一开始就躺平，人会先横在床边地上再滑上去。
        if (tg.pose === 'lie') { this.pose = k < 0.55 ? 'stand' : 'lie'; this.y = (tg.y ?? 0) * Math.min(1, Math.max(0, (k - 0.45) / 0.4)); }
        else { this.pose = tg.pose; this.y = (tg.y ?? 0) * e; }
        if (k >= 1) { this.mode = 'act'; this.label = this.actLabel(); }
        this.ph += dt * 3;
        break;
      }
      case 'act': {
        this.ph += dt * 3 * Math.min(3, speed ** 0.3);
        if (this.why === 'free') { this.left -= gameDt; if (this.left <= 0) this.leave(); }
        break;
      }
      case 'leave': {
        this.t += dt * slide;
        const k = Math.min(1, this.t), e = k * k * (3 - 2 * k);
        const a = this.spot.approach;
        this.pos.x = this.from.x + (a.x - this.from.x) * e; this.pos.z = this.from.z + (a.z - this.from.z) * e;
        this.y = this.fromY * (1 - e);
        if (k > 0.3) this.pose = 'stand';
        if (k >= 1) { this.spot.taken = null; this.spot = null; this.why = null; this.mode = 'idle'; this.wait = 0.2 + Math.random(); }
        break;
      }
    }
    // 脚下地面高度（富户屋子有台基）：跟着走平滑过渡，进出门不跳。坐、躺的 spot.y 都是相对这个地面的。
    const gt = groundY(this.pos.x, this.pos.z);
    this.gy = this.gy == null ? gt : this.gy + (gt - this.gy) * Math.min(1, dt * 8);
    this.place();
    // 坐定、躺定、站定以后放动作库里的动作：按地方和为什么来挑一套，几段轮着做；快进时动作也跟着快一点。
    let act = null;
    if (this.mode === 'act' && this.spot) act = this.player.step(actionSet(this.spot.station.type, this.why, this.pose), dt * Math.min(2.5, speed ** 0.3));
    this.fig.animate(dt, this.pose, this.ph, this.mode === 'walk', act?.joints, act?.props);
  }

  leave(bumped) {
    if (this.mode === 'walk' || this.mode === 'idle') {
      if (this.spot) this.spot.taken = null;
      this.spot = null; this.why = null; this.mode = 'idle'; this.path = []; return;
    }
    if (this.mode === 'leave') return;
    this.mode = 'leave'; this.t = 0; this.from = { ...this.pos }; this.fromY = this.y || 0;
    this.label = bumped ? '让座' : '起身';
  }

  actLabel() {
    const type = this.spot.station.type;
    if (this.why === 'night') return this.theme.acts.night ?? this.theme.acts[type];
    if (this.why === 'cook') return this.theme.acts.cook ?? this.theme.acts[type];
    if (this.why === 'meal') return this.theme.acts.meal ?? this.theme.acts.dining;
    if (this.why === 'bath') return this.theme.acts.bath ?? this.theme.acts[type];
    return this.theme.acts[type] || '待着';
  }

  turnTo(a, dt) { this.face = lerpAngle(this.face, a, 1 - Math.exp(-dt * 10)); }

  // Put the figure in the world for its pose: lying and swimming pivot about the feet, so
  // the feet go half a body back from the spot.
  place() {
    const r = this.fig.root, B = this.fig.B;
    const lying = this.pose === 'lie' || this.pose === 'swim';
    const bodyLen = this.fig.height;
    let x = this.pos.x, z = this.pos.z, y = (this.y || 0) + (this.gy || 0);
    if (lying && (this.mode === 'act' || this.mode === 'enter' || this.mode === 'leave')) {
      const dir = this.pose === 'swim' ? -1 : 1;
      x += Math.sin(this.face) * bodyLen * 0.5 * dir; z += Math.cos(this.face) * bodyLen * 0.5 * dir;
      y += this.pose === 'swim' ? -0.05 : B.BODY[0] * 0.5 * this.fig.S;
      r.rotation.x = this.pose === 'swim' ? Math.PI / 2 : -Math.PI / 2;
    } else {
      r.rotation.x = 0;
      if (['sit', 'desk', 'bathe'].includes(this.pose)) y += (B.LEG_R - B.HIP) * this.fig.S;
    }
    r.position.set(x, y + 0.08, z);
    r.rotation.y = this.face;
  }
}

function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  return a + d * t;
}
