// 做事的动作库：每样事（按地方 + 为什么来）有几段动作轮着做，有的手里拿着家什。
// 动作写成关节角度的关键帧（秒），首尾相接循环；搬去 Godot 时可以照这张表生成 AnimationPlayer 的轨道。
//
// 关节（弧度）：
//   armL/armR   胳膊前后：负 = 往前抬（-1.57 平举，-3 举过头顶）
//   armLz/armRz 胳膊外展：armLz 正 = 左臂往外张，armRz 负 = 右臂往外张；反过来是往身前收
//   elbowL/R    手肘：负 = 弯（-1.5 前臂端平）
//   thighL/R    大腿：负 = 往前抬；kneeL/R 膝盖：正 = 往后弯
//   lean 弯腰（正 = 往前），twist 转腰，side 侧歪，head 低头（正），headY 扭头，headZ 歪头
// 站着的动作会按两条腿算骨盆高度，蹲下去脚还踩在地上。
// 道具 props：{ R: 'axe' } 右手拿斧头；L 左手。见 people.js 的 PROPS。

const SIT = { thighL: -1.45, thighR: -1.45, kneeL: 1.45, kneeR: 1.45 };
const SQUAT = { thighL: -1.35, thighR: -1.2, kneeL: 2.3, kneeR: 2.1, lean: 0.45 };
const HALF = { thighL: -0.55, thighR: -0.4, kneeL: 0.9, kneeR: 0.75, lean: 0.35 };     // 半蹲、弯腰
const k = (t, j) => ({ t, j });

// 一段动作：len 秒一个循环，base 打底，keys 里每一帧只写变了的关节。
const clip = (len, base, keys, props = {}) => ({ len, base, keys, props });

export const CLIPS = {
  // ---------------------------------------------------------------- 做饭（灶台）
  stir: clip(1.6, { armL: -0.65, elbowL: -1.0, armLz: -0.15, lean: 0.18, head: 0.5, elbowR: -1.1 }, [
    k(0, { armR: -0.85, armRz: 0.1 }), k(0.4, { armR: -1.05, armRz: -0.1 }), k(0.8, { armR: -0.95, armRz: -0.3 }), k(1.2, { armR: -0.75, armRz: -0.05 }),
  ], { R: 'spatula' }),
  toss: clip(1.4, { lean: 0.15, head: 0.45 }, [
    k(0, { armL: -0.7, elbowL: -1.0, armR: -0.8, elbowR: -1.1 }), k(0.35, { armL: -0.95, elbowL: -1.3, armR: -1.0, elbowR: -1.3, lean: 0.05 }),
    k(0.55, { armL: -0.6, elbowL: -0.9, armR: -0.75, elbowR: -1.0, lean: 0.2 }), k(1.0, { armL: -0.7, elbowL: -1.0, armR: -0.8, elbowR: -1.1 }),
  ], { R: 'spatula' }),
  stoke: clip(3.2, { ...SQUAT, head: 0.3 }, [                                   // 蹲下往灶膛里添柴
    k(0, { armR: -0.4, elbowR: -0.6, armL: -0.3, elbowL: -0.9 }), k(0.8, { armR: -1.1, elbowR: -0.3, twist: -0.2 }),
    k(1.6, { armR: -1.3, elbowR: -0.1, twist: -0.1 }), k(2.4, { armR: -0.6, elbowR: -0.8, armL: -0.6, elbowL: -1.2 }),
  ], { R: 'stick' }),
  taste: clip(2.6, { armL: -0.65, elbowL: -1.0, lean: 0.1 }, [
    k(0, { armR: -0.9, elbowR: -1.1, head: 0.45 }), k(0.7, { armR: -0.7, elbowR: -2.2, armRz: 0.35, head: 0.05 }),
    k(1.4, { armR: -0.7, elbowR: -2.25, armRz: 0.35, head: -0.05, headZ: 0.1 }), k(2.0, { armR: -0.9, elbowR: -1.1, head: 0.45 }),
  ], { R: 'ladle' }),

  // ---------------------------------------------------------------- 水缸舀水
  scoop: clip(3.0, { ...HALF }, [
    k(0, { armR: -0.6, elbowR: -0.6, armL: -0.3, head: 0.5 }), k(0.8, { armR: -0.9, elbowR: -0.2, lean: 0.6, head: 0.6 }),
    k(1.5, { armR: -1.2, elbowR: -1.0, lean: 0.3, head: 0.3 }), k(2.2, { armR: -1.0, elbowR: -1.0, armRz: 0.4, twist: 0.35, head: 0.4 }),
  ], { R: 'ladle' }),

  // ---------------------------------------------------------------- 劈柴、码柴
  chop: clip(1.7, { thighL: -0.25, kneeL: 0.25, thighR: 0.15, armLz: -0.15, armRz: 0.15 }, [
    k(0, { armL: -2.9, armR: -2.9, elbowL: -0.6, elbowR: -0.6, lean: -0.15, head: -0.2 }),
    k(0.7, { armL: -3.0, armR: -3.0, elbowL: -0.7, elbowR: -0.7, lean: -0.2, head: -0.25 }),
    k(0.95, { armL: -1.0, armR: -1.0, elbowL: -0.2, elbowR: -0.2, lean: 0.45, head: 0.45 }),
    k(1.3, { armL: -1.1, armR: -1.1, elbowL: -0.3, elbowR: -0.3, lean: 0.4, head: 0.4 }),
  ], { R: 'axe' }),
  stack: clip(3.4, {}, [
    k(0, { ...SQUAT, armL: -0.9, armR: -0.9, elbowL: -0.4, elbowR: -0.4, head: 0.5 }),
    k(1.0, { ...SQUAT, armL: -0.7, armR: -0.7, elbowL: -1.2, elbowR: -1.2, head: 0.3 }),
    k(1.8, { armL: -0.9, armR: -0.9, elbowL: -1.4, elbowR: -1.4, twist: 0.6, lean: 0.15, head: 0.2 }),
    k(2.6, { armL: -1.1, armR: -1.1, elbowL: -0.8, elbowR: -0.8, twist: 0.7, lean: 0.35, head: 0.4 }),
  ], { R: 'log' }),

  // ---------------------------------------------------------------- 推磨
  grind: clip(2.4, { armL: -1.1, armR: -1.1, elbowL: -0.5, elbowR: -0.5, armLz: -0.2, armRz: 0.2, lean: 0.4, head: 0.1 }, [
    k(0, { thighL: -0.5, kneeL: 0.6, thighR: 0.25, kneeR: 0.2 }), k(0.6, { thighL: -0.3, kneeL: 0.4, thighR: 0.3, lean: 0.5, elbowL: -0.3, elbowR: -0.3 }),
    k(1.2, { thighR: -0.5, kneeR: 0.6, thighL: 0.25, kneeL: 0.2 }), k(1.8, { thighR: -0.3, kneeR: 0.4, thighL: 0.3, lean: 0.5, elbowL: -0.3, elbowR: -0.3 }),
  ]),
  pour_grain: clip(3.0, { ...HALF, lean: 0.2 }, [
    k(0, { armL: -1.0, elbowL: -1.2, armR: -1.0, elbowR: -1.2, head: 0.4 }), k(1.0, { armL: -1.3, elbowL: -1.1, armR: -1.3, elbowR: -0.9, armRz: 0.3, head: 0.5 }),
    k(2.0, { armL: -1.3, elbowL: -1.1, armR: -1.3, elbowR: -0.4, armRz: 0.3, head: 0.55 }),
  ], { R: 'scoop' }),

  // ---------------------------------------------------------------- 打水（井上的辘轳）
  crank: clip(1.8, { armL: -1.2, elbowL: -0.6, lean: 0.25, head: 0.3, thighL: -0.2, kneeL: 0.2 }, [
    k(0, { armR: -1.6, elbowR: -0.3 }), k(0.45, { armR: -1.9, elbowR: -1.1 }), k(0.9, { armR: -1.4, elbowR: -1.7 }), k(1.35, { armR: -1.1, elbowR: -0.8 }),
  ]),
  lift_bucket: clip(3.2, {}, [
    k(0, { ...HALF, armL: -1.0, armR: -1.0, elbowL: -0.3, elbowR: -0.3, head: 0.5 }),
    k(1.2, { armL: -1.3, armR: -1.3, elbowL: -1.3, elbowR: -1.3, lean: 0.1, head: 0.2 }),
    k(2.2, { armL: -1.2, armR: -1.2, elbowL: -1.0, elbowR: -1.0, twist: -0.5, lean: 0.4, head: 0.5 }),
  ], { R: 'bucket' }),

  // ---------------------------------------------------------------- 晾衣裳
  hang: clip(4.0, {}, [
    k(0, { ...HALF, lean: 0.7, armL: -0.9, armR: -0.9, elbowL: -0.3, elbowR: -0.3, head: 0.6 }),
    k(1.2, { armL: -1.6, armR: -1.6, elbowL: -0.6, elbowR: -0.6, head: 0.1 }),
    k(2.0, { armL: -2.7, armR: -2.7, elbowL: -0.4, elbowR: -0.4, armLz: 0.3, armRz: -0.3, head: -0.35 }),
    k(3.0, { armL: -2.6, armR: -2.6, elbowL: -0.5, elbowR: -0.5, armLz: 0.45, armRz: -0.45, head: -0.3 }),
  ], { R: 'cloth' }),
  shake: clip(1.2, { armL: -1.4, armR: -1.4, armLz: 0.25, armRz: -0.25, head: 0.1 }, [
    k(0, { elbowL: -0.4, elbowR: -0.4 }), k(0.3, { elbowL: -1.0, elbowR: -1.0, armL: -1.6, armR: -1.6 }), k(0.6, { elbowL: -0.3, elbowR: -0.3, armL: -1.3, armR: -1.3 }),
  ], { R: 'cloth' }),

  // ---------------------------------------------------------------- 晒场：耙谷子、扬场
  rake: clip(2.2, { thighL: -0.35, kneeL: 0.35, thighR: 0.2, armLz: -0.2, armRz: 0.1, head: 0.5 }, [
    k(0, { armL: -1.3, armR: -0.9, elbowL: -0.5, elbowR: -1.0, lean: 0.5 }), k(1.0, { armL: -0.7, armR: -0.4, elbowL: -0.9, elbowR: -1.4, lean: 0.25 }),
    k(1.6, { armL: -0.8, armR: -0.5, elbowL: -0.8, elbowR: -1.3, lean: 0.28 }),
  ], { R: 'rake' }),
  winnow: clip(2.0, { thighL: -0.3, kneeL: 0.3, head: 0.1 }, [
    k(0, { ...HALF, armL: -0.9, armR: -0.9, elbowL: -0.6, elbowR: -0.6 }),
    k(0.9, { armL: -1.75, armR: -1.75, elbowL: -0.5, elbowR: -0.5, lean: -0.1, head: -0.3 }),
    k(1.3, { armL: -1.6, armR: -1.6, elbowL: -0.4, elbowR: -0.4, lean: -0.05, head: -0.35 }),
  ], { R: 'shovel' }),

  // ---------------------------------------------------------------- 喂鸡、喂鱼、逗鸟、逗猫、喂马
  scatter: clip(1.5, { armL: -0.4, elbowL: -1.6, armLz: -0.2, head: 0.4, lean: 0.1 }, [
    k(0, { armR: -0.5, elbowR: -1.4, armRz: 0.3 }), k(0.5, { armR: -0.6, elbowR: -1.5, armRz: 0.35 }),
    k(0.75, { armR: -1.2, elbowR: -0.3, armRz: -0.5, twist: -0.2 }), k(1.1, { armR: -1.0, elbowR: -0.4, armRz: -0.4, twist: -0.15 }),
  ], { L: 'basket' }),
  peer: clip(4.0, { ...HALF, lean: 0.55, armL: -0.9, armR: -0.9, elbowL: -0.2, elbowR: -0.2, head: 0.7 }, [
    k(0, { headY: 0.2 }), k(1.5, { headY: -0.25, headZ: 0.1 }), k(2.5, { headY: -0.2 }), k(3.2, { headY: 0.25, headZ: -0.08 }),
  ]),
  sprinkle: clip(2.0, { lean: 0.35, head: 0.6, armL: -0.4, elbowL: -1.5 }, [
    k(0, { armR: -1.1, elbowR: -0.7 }), k(0.5, { armR: -1.25, elbowR: -0.5, armRz: 0.1 }), k(0.8, { armR: -1.2, elbowR: -0.6, armRz: -0.1 }), k(1.3, { armR: -1.15, elbowR: -0.55 }),
  ]),
  bird: clip(3.0, { head: -0.4 }, [
    k(0, { armR: -2.2, elbowR: -0.8, armL: -0.2 }), k(0.4, { armR: -2.3, elbowR: -0.9 }), k(0.8, { armR: -2.2, elbowR: -0.8 }),
    k(1.6, { armR: -0.3, elbowR: -0.2, armL: -0.2, headZ: 0.15, head: -0.35 }), k(2.4, { armR: -0.3, elbowR: -0.2, headZ: -0.1 }),
  ]),
  cat: clip(2.4, { ...SQUAT, head: 0.55 }, [
    k(0, { armR: -1.0, elbowR: -0.3, armL: -0.3, elbowL: -1.0 }), k(0.4, { armR: -0.9, elbowR: -0.5, armRz: 0.2 }),
    k(0.8, { armR: -1.0, elbowR: -0.3, armRz: -0.2 }), k(1.2, { armR: -0.9, elbowR: -0.5, armRz: 0.2 }), k(1.8, { armR: -1.1, elbowR: -0.2, headZ: 0.2 }),
  ]),
  feed_horse: clip(3.0, { head: 0.1 }, [
    k(0, { armR: -1.4, elbowR: -0.4, armL: -1.3, elbowL: -0.5 }), k(1.2, { armR: -1.5, elbowR: -0.3, armL: -1.4, elbowL: -0.4 }),
    k(1.8, { armR: -1.9, elbowR: -0.5, armL: -0.3, elbowL: -0.2, headZ: 0.15 }), k(2.4, { armR: -1.7, elbowR: -0.5, armRz: 0.3 }),
  ], { R: 'hay' }),

  // ---------------------------------------------------------------- 供桌上香、翻旧物
  bow: clip(4.5, { armL: -0.7, armR: -0.7, elbowL: -1.7, elbowR: -1.7, armLz: -0.55, armRz: 0.55 }, [
    k(0, { lean: 0, head: 0.1 }), k(1.0, { lean: 0.55, head: 0.35 }), k(1.8, { lean: 0.55, head: 0.35 }), k(2.8, { lean: 0, head: 0.1 }),
  ], { R: 'incense' }),
  pray: clip(5.0, { armL: -0.55, armR: -0.55, elbowL: -1.95, elbowR: -1.95, armLz: -0.62, armRz: 0.62, head: 0.35 }, [
    k(0, { lean: 0.05 }), k(2.5, { lean: 0.1, head: 0.45 }),
  ]),
  rummage: clip(4.0, { ...SQUAT, head: 0.5 }, [
    k(0, { armL: -1.1, armR: -1.1, elbowL: -0.3, elbowR: -0.3 }), k(1.0, { armL: -1.0, armR: -1.2, elbowL: -0.4, elbowR: -0.2, twist: 0.15 }),
    k(2.0, { armL: -1.0, armR: -1.0, elbowL: -1.8, elbowR: -1.8, armLz: -0.2, armRz: 0.2, lean: 0.15, head: 0.3 }),
    k(3.2, { armL: -1.0, armR: -1.0, elbowL: -1.8, elbowR: -1.8, armLz: -0.2, armRz: 0.2, lean: 0.15, head: 0.35, headZ: 0.15 }),
  ], { R: 'keepsake' }),

  // ---------------------------------------------------------------- 太极：云手、揽雀尾，慢慢地挪重心
  taiji: clip(12, { thighL: -0.35, thighR: -0.35, kneeL: 0.55, kneeR: 0.55 }, [
    k(0, { armL: -1.2, elbowL: -0.9, armR: -0.4, elbowR: -0.5, armLz: -0.2, twist: 0.4, side: 0.05, headY: 0.4 }),
    k(3, { armR: -1.2, elbowR: -0.9, armL: -0.4, elbowL: -0.5, armRz: 0.2, twist: -0.4, side: -0.05, headY: -0.4 }),
    k(6, { armL: -1.3, elbowL: -0.4, armR: -1.3, elbowR: -0.4, armLz: 0.2, armRz: -0.2, twist: 0, thighL: -0.6, kneeL: 0.8, lean: 0.05 }),
    k(8, { armL: -1.6, elbowL: -1.2, armR: -1.6, elbowR: -1.2, armLz: -0.3, armRz: 0.3, twist: 0, thighR: -0.6, kneeR: 0.8, lean: -0.05 }),
    k(10, { armL: -0.6, elbowL: -0.3, armR: -0.6, elbowR: -0.3, armLz: 0.15, armRz: -0.15, twist: 0.2 }),
  ]),

  // ---------------------------------------------------------------- 书案：写字、磨墨、看书
  write: clip(2.2, { ...SIT, armL: -0.9, elbowL: -1.2, armLz: -0.25, lean: 0.25, head: 0.55 }, [
    k(0, { armR: -1.0, elbowR: -1.1, armRz: 0.1 }), k(0.4, { armR: -0.95, elbowR: -0.95, armRz: 0.05 }), k(0.8, { armR: -1.05, elbowR: -1.15, armRz: -0.05 }),
    k(1.2, { armR: -0.95, elbowR: -1.0, armRz: 0.12 }), k(1.7, { armR: -1.0, elbowR: -1.05, armRz: 0.02 }),
  ], { R: 'brush' }),
  ink: clip(1.2, { ...SIT, armL: -0.9, elbowL: -1.2, lean: 0.25, head: 0.5 }, [
    k(0, { armR: -1.0, elbowR: -1.2, armRz: 0.25 }), k(0.3, { armR: -1.1, elbowR: -1.0, armRz: 0.15 }), k(0.6, { armR: -1.0, elbowR: -1.2, armRz: 0.05 }), k(0.9, { armR: -0.9, elbowR: -1.35, armRz: 0.15 }),
  ]),
  read: clip(6.0, { ...SIT, armL: -0.9, armR: -0.9, elbowL: -1.3, elbowR: -1.3, armLz: -0.15, armRz: 0.15, head: 0.45, lean: 0.1 }, [
    k(0, { headY: 0.08 }), k(4.0, { headY: -0.1 }), k(4.5, { armR: -1.1, elbowR: -1.0, armRz: -0.15 }), k(5.2, { headY: 0.08 }),
  ], { L: 'book' }),
  think: clip(5.0, { ...SIT, armR: -0.9, elbowR: -2.1, armRz: 0.25, armL: -0.7, elbowL: -1.4, armLz: -0.3, lean: 0.15 }, [
    k(0, { head: 0.0, headY: 0.2, headZ: 0.12 }), k(2.5, { head: -0.1, headY: -0.15, headZ: 0.15 }),
  ]),

  // ---------------------------------------------------------------- 梳妆、刺绣
  comb: clip(2.0, { ...SIT, armL: -0.6, elbowL: -1.1, head: 0.05, headZ: -0.15 }, [
    k(0, { armR: -2.4, elbowR: -1.8, armRz: -0.3 }), k(0.8, { armR: -1.7, elbowR: -1.5, armRz: -0.45 }), k(1.2, { armR: -1.5, elbowR: -1.3, armRz: -0.45 }),
  ], { R: 'comb' }),
  mirror: clip(4.0, { ...SIT, armL: -1.2, elbowL: -2.0, armLz: -0.1, armR: -0.5, elbowR: -0.9 }, [
    k(0, { headY: 0.25, headZ: 0.1 }), k(1.6, { headY: -0.25, headZ: -0.08 }), k(2.8, { headY: 0, head: -0.05 }),
  ]),
  sew: clip(2.6, { ...SIT, armL: -1.0, elbowL: -1.0, armLz: -0.25, lean: 0.25, head: 0.55 }, [
    k(0, { armR: -1.0, elbowR: -1.1 }), k(0.5, { armR: -1.1, elbowR: -1.0 }), k(1.3, { armR: -1.5, elbowR: -1.9, armRz: -0.4, head: 0.35 }), k(1.9, { armR: -1.3, elbowR: -1.6, armRz: -0.3 }),
  ], { R: 'needle' }),

  // ---------------------------------------------------------------- 吃饭、喝茶、下棋、闲坐
  eat: clip(2.4, { ...SIT, armL: -0.9, elbowL: -1.4, armLz: -0.3, head: 0.25 }, [
    k(0, { armR: -0.9, elbowR: -1.2, armRz: 0.25, head: 0.35 }), k(0.6, { armR: -1.0, elbowR: -1.0, armRz: 0.3, head: 0.35 }),
    k(1.1, { armR: -0.9, elbowR: -2.2, armRz: 0.35, head: 0.05 }), k(1.6, { armR: -0.9, elbowR: -2.15, armRz: 0.3, head: 0.1 }),
  ], { L: 'bowl', R: 'chopsticks' }),
  sip: clip(4.0, { ...SIT, armL: -0.4, elbowL: -1.2 }, [
    k(0, { armR: -0.6, elbowR: -1.4, armRz: 0.15 }), k(1.0, { armR: -0.8, elbowR: -2.2, armRz: 0.3, head: -0.15 }),
    k(1.8, { armR: -0.8, elbowR: -2.25, armRz: 0.3, head: -0.2 }), k(2.6, { armR: -0.6, elbowR: -1.4, armRz: 0.15, head: 0.05 }),
  ], { R: 'cup' }),
  fan: clip(1.4, { ...SIT, armL: -0.35, elbowL: -0.8, head: 0.05 }, [
    k(0, { armR: -0.9, elbowR: -1.7, armRz: 0.3 }), k(0.35, { armR: -0.9, elbowR: -1.5, armRz: 0.15 }), k(0.7, { armR: -0.9, elbowR: -1.7, armRz: 0.3 }),
  ], { R: 'fan' }),
  chat: clip(5.0, { ...SIT, armL: -0.35, elbowL: -0.7 }, [
    k(0, { armR: -0.4, elbowR: -0.8, headY: 0.4, head: 0 }), k(1.0, { armR: -0.9, elbowR: -1.2, armRz: -0.3, headY: 0.45, head: -0.05 }),
    k(1.6, { armR: -0.7, elbowR: -1.0, armRz: -0.15, headY: 0.35, headZ: 0.1 }), k(2.6, { armR: -0.4, elbowR: -0.8, headY: 0.4 }),
    k(3.8, { armL: -0.8, elbowL: -1.2, armLz: 0.2, headY: 0.3, head: 0.05 }),
  ]),
  doze: clip(6.0, { ...SIT, armL: -0.3, elbowL: -0.9, armR: -0.3, elbowR: -0.9, armLz: -0.25, armRz: 0.25, lean: -0.1 }, [
    k(0, { head: 0.35, headZ: 0.12 }), k(3.0, { head: 0.5, headZ: 0.18 }), k(3.4, { head: 0.15, headZ: 0.05 }),
  ]),
  chess: clip(4.0, { ...SIT, lean: 0.25, head: 0.55, armL: -0.7, elbowL: -1.4, armLz: -0.3 }, [
    k(0, { armR: -0.8, elbowR: -2.2, armRz: 0.2 }), k(1.6, { armR: -0.8, elbowR: -2.2, armRz: 0.2, headY: 0.15 }),
    k(2.2, { armR: -1.2, elbowR: -0.5, armRz: 0.05, lean: 0.4 }), k(2.8, { armR: -1.2, elbowR: -0.5, lean: 0.4 }),
  ]),

  // ---------------------------------------------------------------- 躺着、泡澡
  sleep: clip(8.0, { armL: 0.05, armR: 0.05, armLz: 0.1, armRz: -0.1 }, [
    k(0, { headY: 0.0 }), k(4.0, { headY: 0.25, armR: -0.6, elbowR: -1.2, armRz: 0.4 }), k(7.0, { headY: 0.2, armR: -0.5, elbowR: -1.1, armRz: 0.35 }),
  ]),
  soak: clip(6.0, { thighL: -1.2, thighR: -1.2, kneeL: 0.9, kneeR: 0.9, armL: -0.2, armR: -0.2, armLz: 0.6, armRz: -0.6, elbowL: -0.3, elbowR: -0.3, lean: -0.3 }, [
    k(0, { head: -0.1 }), k(3.0, { head: -0.25, headZ: 0.1 }),
  ]),
  scrub: clip(1.4, { thighL: -1.2, thighR: -1.2, kneeL: 0.9, kneeR: 0.9, lean: 0.05, head: 0.3 }, [
    k(0, { armR: -1.0, elbowR: -2.0, armRz: 0.6, armL: -1.0, elbowL: -1.2 }), k(0.35, { armR: -0.8, elbowR: -1.7, armRz: 0.5, armL: -1.0, elbowL: -1.2 }),
    k(0.7, { armR: -1.0, elbowR: -2.0, armRz: 0.6, armL: -1.0, elbowL: -1.2 }), k(1.05, { armR: -0.8, elbowR: -1.7, armRz: 0.5 }),
  ], { R: 'cloth' }),
  splash: clip(2.0, { thighL: -1.2, thighR: -1.2, kneeL: 0.9, kneeR: 0.9, head: 0.1 }, [
    k(0, { armL: -0.6, armR: -0.6, elbowL: -0.5, elbowR: -0.5, lean: 0.35, head: 0.45 }),
    k(0.7, { armL: -1.5, armR: -1.5, elbowL: -2.2, elbowR: -2.2, armLz: -0.25, armRz: 0.25, lean: 0.05, head: -0.1 }),
    k(1.3, { armL: -0.9, armR: -0.9, elbowL: -2.3, elbowR: -2.3, armLz: 0.3, armRz: -0.3, head: -0.15 }),
  ]),

  // ---------------------------------------------------------------- 站着闲待、散步（背手）
  idle: clip(5.0, { armLz: 0.05, armRz: -0.05 }, [k(0, { headY: 0.15 }), k(2.5, { headY: -0.2, head: 0.05 })]),
  stretch: clip(3.0, {}, [
    k(0, { armL: -0.2, armR: -0.2 }), k(1.0, { armL: -3.0, armR: -3.0, elbowL: -0.2, elbowR: -0.2, lean: -0.15, head: -0.3 }),
    k(1.8, { armL: -3.0, armR: -3.0, elbowL: -0.1, elbowR: -0.1, lean: -0.2, side: 0.12, head: -0.3 }), k(2.4, { armL: -0.3, armR: -0.3 }),
  ]),
};

// 每样事有哪几段，权重越大越常做。rest 是做一阵停一下（站着就看看四周，坐着就喝口茶）。
const SETS = {
  cook: [['stir', 5], ['toss', 2], ['stoke', 2], ['taste', 1]],
  vat: [['scoop', 1]],
  woodpile: [['chop', 4], ['stack', 1], ['stretch', 0.4]],
  millstone: [['grind', 4], ['pour_grain', 1]],
  well_head: [['crank', 3], ['lift_bucket', 1]],
  clothesline: [['hang', 3], ['shake', 1]],
  grain_heap: [['rake', 3], ['winnow', 2], ['stretch', 0.4]],
  coop: [['scatter', 3], ['peer', 1]],
  fish_vat: [['peer', 2], ['sprinkle', 2]],
  birdcage: [['bird', 1], ['idle', 0.4]],
  keepsake_chest: [['rummage', 1]],
  altar: [['bow', 2], ['pray', 2]],
  long_altar: [['bow', 2], ['pray', 2]],
  taiji: [['taiji', 1]],
  cat_play: [['cat', 1]],
  feed_horse: [['feed_horse', 1]],
  desk: [['write', 4], ['ink', 1], ['read', 2], ['think', 1]],
  study_desk: [['write', 3], ['ink', 1], ['read', 3], ['think', 1]],
  dresser: [['comb', 3], ['mirror', 2]],
  embroidery_stand: [['sew', 1]],
  chess_table: [['chess', 1]],
  meal: [['eat', 1]],
  sit: [['sip', 3], ['chat', 3], ['fan', 2], ['doze', 1]],
  sleep: [['sleep', 1]],
  bath: [['soak', 3], ['scrub', 2], ['splash', 1]],
  stand: [['idle', 3], ['stretch', 1]],
};

// 这个人现在该做哪一套：先看为什么来（吃饭、做饭、睡觉、洗澡），再看地方，最后按姿势兜底。
export function actionSet(type, why, pose) {
  if (why === 'meal') return 'meal';
  if (why === 'cook') return 'cook';
  if (why === 'bath' || pose === 'bathe') return 'bath';
  if (pose === 'lie') return 'sleep';
  if (SETS[type]) return type;
  if (pose === 'sit') return 'sit';
  if (pose === 'stand' || pose === 'work' || pose === 'feed') return 'stand';
  return null;
}

// 一个人身上的动作播放器：挑一段，放几遍，换下一段（不连着重复同一段，只有一段的就一直放）。
export class Player {
  constructor(seed = Math.random()) { this.set = null; this.clip = null; this.t = 0; this.loops = 0; this.r = seed; }
  rand() { this.r = (this.r * 9301 + 49297) % 233280; return this.r / 233280; }
  pick() {
    const list = SETS[this.set], prev = this.clip;
    const pool = list.length > 1 ? list.filter(([n]) => CLIPS[n] !== prev) : list;
    let w = pool.reduce((s, [, x]) => s + x, 0) * this.rand();
    let name = pool[0][0];
    for (const [n, x] of pool) { if ((w -= x) <= 0) { name = n; break; } }
    this.clip = CLIPS[name]; this.name = name; this.t = 0;
    this.loops = Math.max(1, Math.round((this.clip.len < 3 ? 3 : 1.5) + this.rand() * 2));
  }
  // 往前走 dt 秒，返回这一帧的关节目标和手里的东西；set 换了就从头挑。
  step(set, dt) {
    if (!set || !SETS[set]) { this.set = null; return null; }
    if (set !== this.set) { this.set = set; this.clip = null; this.pick(); this.t = this.rand() * this.clip.len; }
    this.t += dt;
    if (this.t >= this.clip.len) { this.t -= this.clip.len; if (--this.loops <= 0) this.pick(); }
    return { joints: sample(this.clip, this.t), props: this.clip.props, name: this.name };
  }
}

const ease = x => x * x * (3 - 2 * x);
export function sample(c, t) {
  const keys = c.keys, n = keys.length;
  let i = n - 1;
  for (let j = 0; j < n; j++) if (keys[j].t <= t) i = j;
  const a = keys[i], b = keys[(i + 1) % n];
  const span = (i + 1 < n ? b.t : c.len + keys[0].t) - a.t;
  const f = span > 0 ? ease(Math.min(1, (t - a.t) / span)) : 0;
  const out = { ...c.base };
  const names = new Set([...Object.keys(a.j), ...Object.keys(b.j)]);
  for (const nm of names) {
    const va = a.j[nm] ?? c.base[nm] ?? 0, vb = b.j[nm] ?? c.base[nm] ?? 0;
    out[nm] = va + (vb - va) * f;
  }
  return out;
}
