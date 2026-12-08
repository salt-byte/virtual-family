// 生活摆设：只在 web3d 里加的家具和杂物（农具、坛罐、筐篓、板凳、墙上挂的东西……），让屋子和院子有人过日子的样子。
// 不写进 Godot 的 rooms.json：Godot 那边屋里要留一半空地给玩家买的家具（design/PLACEMENT.md）。
// 只是摆设，人不能用；默认挡路（人会绕开），贴墙挂的、很矮的写 block: false。
//
// 每一项：
//   model  public/models/<model>.glb（原点在底面中心，正面朝 +z）
//   room   放在哪间（rooms.json 的 id，只有建好的才摆）
//   x, y   在屋里的格子坐标（占地左上角，一格 0.7 米，和 rooms.json 的 props 一样）
//   w, h   占几格（摆好以后在地上的大小，转了 90° 的东西照转完的算）
//   ry     正面朝哪：0 朝南（默认，靠北墙放），90 朝东（靠西墙），180 朝北，270 朝西（靠东墙）
//   s      缩放，默认 1；y0 离地高度（挂墙上、摆在台面上），默认 0
//   block  挡不挡路，默认 true
//
// 下面用几个小函数算贴墙的位置：沿墙方向占整格，离墙方向按物件真实深度算，让背面贴着墙内侧
// （墙厚 0.2、中线在格子边上；院墙厚 0.3）。挡路时只占贴墙那一格（plan.js 按格子中心离物件 0.15 米以内算占）。
// 摆放避开了门口两侧的格子、已有家具和它们的使用位置（plan-pack.js 的 spotsFor()），每间屋留了一格以上的通道。
// 高墙（屋子最北、最西那层）上开着窗（窗台 1.1 米、宽 1 米），挂墙的东西挂在窗和窗之间。

const M = 0.7;
const SIZE = {   // 房间格数（rooms.json），靠南墙、东墙的东西要用
  hall: [15, 9], bedroom: [9, 9], kitchen: [9, 9], woodshed: [9, 9], yard: [25, 11], well: [8, 11], coop_run: [9, 11], gate: [12, 9],
};
const OFF = 0.16;                                     // 背面离墙中线（米）：墙内侧 0.1–0.15，再留一点缝
// 离墙方向的占地（格），中心在 OFF + d/2；深的东西（≥ 0.58 米）封顶 1.28 格、往墙里挪一点，免得多挡一格
const deep = d => Math.min(1.28, (2 * (OFF + d / 2)) / M);

// 靠北墙（正面朝南）：从第 x 格起，沿墙 len 格；d 是物件深（米）
const N = (model, room, x, len, d, o = {}) => ({ model, room, x, y: 0, w: len, h: deep(d), ry: 0, ...o });
// 靠南墙（正面朝北）
const S = (model, room, x, len, d, o = {}) => ({ model, room, x, y: SIZE[room][1] - deep(d), w: len, h: deep(d), ry: 180, ...o });
// 靠西墙（正面朝东）：从第 y 格起
const W = (model, room, y, len, d, o = {}) => ({ model, room, x: 0, y, w: deep(d), h: len, ry: 90, ...o });
// 靠东墙（正面朝西）
const E = (model, room, y, len, d, o = {}) => ({ model, room, x: SIZE[room][0] - deep(d), y, w: deep(d), h: len, ry: 270, ...o });
// 挂墙：side 'N' 或 'W'（只有高墙能挂），at 是沿墙的中心（格），wid/d 是物件宽、深（米），y0 离地
const hang = (model, room, side, at, wid, d, y0) => {
  const c = (2 * (0.1 + 0.01 + d / 2)) / M, l = wid / M;
  return side === 'N' ? { model, room, x: at - l / 2, y: 0, w: l, h: c, ry: 0, y0, block: false }
    : { model, room, x: 0, y: at - l / 2, w: c, h: l, ry: 90, y0, block: false };
};
// 不靠墙的
const at = (model, room, x, y, w, h, o = {}) => ({ model, room, x, y, w, h, ...o });

// 常用尺寸（米，宽 × 深）：D 路在 Blender 里建的 qj_*，加上 Poly Haven 的几件
const PIC = ['qj_new_year_pic', 0.6, 0.02], CHILI = ['qj_chili_corn', 0.6, 0.1];

export const EXTRAS = [
  // ------------------------------------------------ 堂屋 hall 15×9：北墙书案(5–6)、供桌(10–11)、旧物匣(2)，饭桌在 8–10 × 5–6；
  // 门：南墙 6–7、西墙第 5 行、东墙第 5 行（通卧房）。北墙、西墙是高墙。
  N('ceramic_pot', 'hall', 0, 1, 0.5, { s: 0.9 }),                 // 墙角的坛子
  N('qj_trunk', 'hall', 7, 2, 0.5),                                // 书案和供桌之间的板箱
  N('antique_ceramic_vase_01', 'hall', 12, 1, 0.26, { s: 1.4 }),
  N('chinese_cabinet', 'hall', 13, 1, 0.34, { s: 0.62 }),           // 柜子（1.4 米高，躲开窗）
  N('ceramic_pot', 'hall', 14, 1, 0.5, { s: 0.8, ry: 30 }),
  W('qj_bench_long', 'hall', 1, 2, 0.25),                          // 西墙条凳
  W('qj_chair_wood', 'hall', 3, 1, 0.46),
  W('qj_trunk', 'hall', 7, 2, 0.5),
  E('chinese_armchair', 'hall', 1, 1, 0.47, { s: 0.6 }),           // 东墙：两把太师椅夹一张茶几
  E('chinese_tea_table', 'hall', 2, 1, 0.63, { s: 0.75 }),
  E('chinese_armchair', 'hall', 3, 1, 0.47, { s: 0.6 }),
  E('ceramic_pot', 'hall', 8, 1, 0.5, { s: 0.8 }),
  S('qj_bench_long', 'hall', 2, 2, 0.25),                          // 南墙（矮墙）条凳、靠背椅
  S('qj_chair_wood', 'hall', 11, 1, 0.46),
  S('qj_chair_wood', 'hall', 12, 1, 0.46),
  hang(PIC[0], 'hall', 'N', 4.6, PIC[1], PIC[2], 1.3),   // 年画：书案上方、板箱上方、西墙门边
  hang(PIC[0], 'hall', 'N', 8.9, PIC[1], PIC[2], 1.3),
  hang(PIC[0], 'hall', 'W', 4.0, PIC[1], PIC[2], 1.3),
  // 堂屋西半边：一张苇席，席上一张小炕桌（茶壶茶碗红枣），两边两个蒲团，针线笸箩——白天老人孩子盘腿坐着说话、做针线。
  at('qj_rug_reed', 'hall', 2.07, 3.5, 2.86, 2, { block: false }),
  at('qj_kang_table', 'hall', 3, 4, 1, 1, { ry: 90 }),
  at('qj_cushion', 'hall', 2.25, 4, 1, 1, { block: false }),
  at('qj_cushion', 'hall', 3.75, 4, 1, 1, { block: false }),
  at('qj_sewing_basket', 'hall', 2.3, 4.8, 0.6, 0.6, { block: false }),
  at('qj_oil_lamp', 'hall', 1, 3, 1, 1),                           // 席子西北角的灯台
  E('qj_tea_set', 'hall', 2, 1, 0.63, { y0: 0.375, block: false }), // 茶几上的茶盘（茶几 0.75 倍，面高 0.375）
  at('qj_book_stack', 'hall', 5.2, 0.33, 0.46, 0.34, { y0: 0.79, block: false }),   // 书案西头一摞线装书
  S('qj_flower_pot_chrys', 'hall', 9, 1, 0.38),                    // 南墙根一盆菊花
  S('qj_cushion', 'hall', 5, 1, 0.42, { block: false }),           // 门边的蒲团

  // ------------------------------------------------ 卧房 bedroom 9×9：炕占 0–2 × 0–1，炕前第 2 行是上炕的位置；
  // 门：西墙第 5 行（通堂屋）、东墙第 5 行、南墙第 3 格。北墙是高墙。
  N('qj_trunk', 'bedroom', 3, 2, 0.5),                             // 炕边的板箱
  // 炕上五口人并排睡满了，叠好的花被摞在炕梢的板箱上（板箱高 0.87）
  N('qj_quilt_stack', 'bedroom', 3, 2, 0.5, { y0: 0.87, block: false }),
  N('wooden_crate_01', 'bedroom', 5, 1, 0.35, { s: 0.8 }),           // 窗下一只旧木箱当几子，上面一盆兰草
  N('qj_orchid', 'bedroom', 5, 1, 0.35, { y0: 0.33, block: false }),
  N('ceramic_pot', 'bedroom', 6, 1, 0.5, { s: 0.7 }),
  N('wooden_crate_01', 'bedroom', 7, 2, 0.41),                     // 衣箱
  E('qj_washstand', 'bedroom', 1, 1, 0.45),                        // 脸盆架
  E('qj_spinning_wheel', 'bedroom', 2, 2, 0.5),                    // 纺车
  E('chinese_cabinet', 'bedroom', 8, 1, 0.28, { s: 0.5 }),         // 衣柜
  W('qj_bench_long', 'bedroom', 7, 2, 0.25),
  S('wooden_bucket_01', 'bedroom', 6, 1, 0.34, { s: 0.9 }),
  hang(CHILI[0], 'bedroom', 'N', 3.4, CHILI[1], CHILI[2], 1.2),     // 辣椒玉米串（两扇窗中间）
  hang(PIC[0], 'bedroom', 'N', 7.6, PIC[1], PIC[2], 1.3),
  // 屋当中一张苇席，孩子的布老虎、拨浪鼓扔在席上，两个蒲团一个针线笸箩（娘带着孩子在这儿做针线）；炕梢一盏灯台；纺车前一个圆凳。
  at('qj_rug_reed', 'bedroom', 3.07, 4, 2.86, 2, { block: false }),
  at('qj_toys', 'bedroom', 3.6, 4.4, 0.6, 0.6, { ry: 20, block: false }),
  at('qj_cushion', 'bedroom', 4.7, 4.9, 0.6, 0.6, { block: false }),
  at('qj_cushion', 'bedroom', 3.4, 5.1, 0.6, 0.6, { block: false }),
  at('qj_sewing_basket', 'bedroom', 4.0, 5.2, 0.5, 0.5, { block: false }),
  at('qj_oil_lamp', 'bedroom', 3, 2, 1, 1),
  at('qj_round_stool', 'bedroom', 7, 2, 1, 1),

  // ------------------------------------------------ 灶间 kitchen 9×9：灶台 0–1 × 0（右手边地上有只水桶）、水缸 5 × 0、碗柜 0 × 3；
  // 门：北墙第 3 格（通柴房）、东墙第 3 行（通院子）。西墙是高墙（窗在第 1.7–3.1、6.3–7.7 行）。
  N('qj_pickle_jars', 'kitchen', 6, 2, 0.4),                       // 腌菜坛子
  N('qj_rice_jar', 'kitchen', 8, 1, 0.5),                          // 米缸
  W('qj_firewood_basket', 'kitchen', 4, 1, 0.5),                   // 柴禾筐，离灶近
  W('qj_chopping_table', 'kitchen', 5, 2, 0.6),                    // 案板桌
  W('qj_broom_rack', 'kitchen', 8, 1, 0.3),                        // 扫帚簸箕
  E('ceramic_pot', 'kitchen', 6, 1, 0.5, { s: 0.8 }),
  E('wooden_bucket_02', 'kitchen', 7, 1, 0.62),
  S('qj_bench_long', 'kitchen', 2, 2, 0.25),
  at('chinese_tea_table', 'kitchen', 4, 5, 1, 1, { s: 0.75 }),     // 小饭桌和板凳
  at('wooden_stool_02', 'kitchen', 3, 5, 1, 1, { s: 2.4, ry: 90 }),
  at('qj_fruit_plate', 'kitchen', 4, 5, 1, 1, { y0: 0.375, block: false }),   // 小饭桌上一盘红枣
  // 澡盆：灶间东南角（第 5–6 格 × 第 6–7 行），离灶近，热水好提。晚饭后一家人轮流洗（theme-qijia 的 life.bath）。
  { type: 'bath_tub', model: 'qj_bath_tub', room: 'kitchen', x: 5, y: 6, w: 2, h: 2, ry: 0 },
  hang(CHILI[0], 'kitchen', 'W', 4.7, CHILI[1], CHILI[2], 1.2),     // 墙上挂的辣椒玉米（案板桌上方）

  // ------------------------------------------------ 柴房 woodshed 9×9：柴垛 0–2 × 0–1，劈柴的位置在第 2–3 行；
  // 门：南墙第 3 格（通灶间）。北墙、西墙、东墙都是高墙。
  N('qj_farm_tools', 'woodshed', 3, 2, 0.3),                       // 农具靠墙
  N('qj_firewood_stack', 'woodshed', 5, 2, 0.5),
  N('qj_baskets', 'woodshed', 7, 2, 0.6),                          // 竹筐背篓
  E('qj_wheelbarrow', 'woodshed', 2, 2, 0.6),                      // 独轮车
  E('wooden_crate_01', 'woodshed', 5, 2, 0.41),
  E('wooden_bucket_02', 'woodshed', 8, 1, 0.62),
  W('qj_firewood_stack', 'woodshed', 6, 2, 0.5),
  W('qj_firewood_basket', 'woodshed', 8, 1, 0.5),
  S('wooden_crate_01', 'woodshed', 5, 2, 0.41),

  // ------------------------------------------------ 院子 yard 25×11：石磨 2–3 × 2–3、葡萄架 19–22 × 5–6、晾衣绳 9–12 × 10、字纸篓 0 × 10；
  // 门：北墙 15–16（堂屋）、西墙第 3 行（灶间）；14–17 列是通大门的石板路，空着。北边 9–24 列靠着堂屋、卧房的南墙。
  at('qj_drying_rack', 'yard', 5, 1, 2, 1),                        // 晒匾架
  at('qj_drying_rack', 'yard', 8, 1, 2, 1),
  at('qj_stone_mortar', 'yard', 5, 4, 1, 1),                       // 石臼，挨着石磨
  W('qj_pickle_jars', 'yard', 5, 2, 0.4),                          // 灶间外墙根的坛子
  at('qj_wash_tub', 'yard', 7, 9, 1, 1),                           // 晾衣绳边上的洗衣盆、水桶
  at('wooden_bucket_01', 'yard', 6, 9, 1, 1, { s: 0.9 }),
  N('qj_carry_pole', 'yard', 19, 3, 0.4),                          // 扁担水桶靠在屋墙根
  N('qj_baskets', 'yard', 23, 2, 0.6),
  at('qj_lantern_post', 'yard', 13, 1, 1, 1),                      // 堂屋门两边的灯笼杆
  at('qj_lantern_post', 'yard', 18, 1, 1, 1),
  at('qj_haystack', 'yard', 1, 7, 3, 3),                           // 院子西南角的草垛（放东南角会从镜头里挡住葡萄架）
  at('wooden_stool_02', 'yard', 6, 4, 1, 1, { s: 2.4 }),
  W('qj_gourd_vine', 'yard', 0, 2, 0.5),                           // 西北墙角的葫芦架
  N('qj_flower_bed', 'yard', 10, 2, 0.7),                          // 堂屋窗下的砖砌花池
  N('qj_flower_pot_chrys', 'yard', 14, 1, 0.38),                   // 堂屋门两边各一盆菊花
  N('qj_flower_pot_chrys', 'yard', 17, 1, 0.38),

  // ------------------------------------------------ 井台 well 8×11：井 2–3 × 4–5，打水的位置在第 6 行；门：北墙第 2 格（卧房）、东边第 5 行（鸡舍）。
  N('qj_carry_pole', 'well', 4, 3, 0.4),
  at('qj_wash_tub', 'well', 6, 7, 1, 1),
  at('wooden_bucket_01', 'well', 5, 7, 1, 1, { s: 0.9 }),
  at('ceramic_pot', 'well', 7, 9, 1, 1, { s: 0.8 }),

  // ------------------------------------------------ 鸡舍 coop_run 9×11：鸡笼 0–1 × 0–1；门：北墙第 3 格、西边第 5 行（井台）。
  at('qj_haystack', 'coop_run', 6, 0, 3, 3),
  S('qj_baskets', 'coop_run', 1, 2, 0.6),
  E('wooden_bucket_02', 'coop_run', 5, 1, 0.62),

  // ------------------------------------------------ 大门口 gate 12×9：门槛石 4–6 × 5、石凳 8–9 × 2；院门在南墙 5–6。
  S('qj_lantern_post', 'gate', 3, 1, 0.4),
  S('qj_lantern_post', 'gate', 8, 1, 0.4),
  S('qj_bench_long', 'gate', 0, 2, 0.25),
  S('qj_baskets', 'gate', 10, 2, 0.6),

  // ------------------------------------------------ 院外
  // 竹林 bamboo_grove 12×16：竹丛在 (1.4/6/10.6, 1.7/8/14.3)，灌木若干，摆在空当里。
  at('qj_bench_long', 'bamboo_grove', 8, 4, 2, 1),
  at('qj_baskets', 'bamboo_grove', 8, 10, 2, 1, { ry: 20 }),
  at('wicker_basket_01', 'bamboo_grove', 3, 4, 1, 1, { s: 1.3, block: false }),
  // 河边 riverside 5×24：x ≥ 4.5 是水，桥在 13–16 行。洗衣裳的地方。
  at('qj_wash_tub', 'riverside', 2, 10, 1, 1),
  at('wooden_stool_02', 'riverside', 2, 11, 1, 1, { s: 2.4, ry: 90 }),
  at('wooden_bucket_02', 'riverside', 3, 11, 1, 1),
  at('qj_baskets', 'riverside', 1, 18, 2, 1),
  // 田埂 field_ridge 30×8：一整片庄稼，田埂在 9.6–10.4、19.6–20.4 列。收完的地头堆着草垛。
  at('qj_haystack', 'field_ridge', 25, 1, 3, 3),
  at('qj_haystack', 'field_ridge', 1, 4, 3, 3),
  at('qj_baskets', 'field_ridge', 9, 0, 1, 2, { ry: 90 }),
  at('wooden_bucket_01', 'field_ridge', 20, 0, 1, 1, { s: 0.9 }),
  // 后山小路 hill_path 45×5：土路在 1.5–3 行。
  at('qj_firewood_stack', 'hill_path', 8, 4, 2, 1),
  at('qj_bench_long', 'hill_path', 24, 0, 2, 1),
  at('qj_baskets', 'hill_path', 30, 0, 2, 1),
  // 村口大树下 village_tree 15×8：树干在 (7.5, 2.6)，土路在 3.6–5.4 行。
  at('qj_bench_long', 'village_tree', 7, 0, 2, 1),                 // 树下两条长凳，朝着树
  at('qj_bench_long', 'village_tree', 5, 2, 1, 2, { ry: 90 }),
  at('qj_haystack', 'village_tree', 11, 0, 3, 3),
  at('qj_baskets', 'village_tree', 2, 0, 2, 1),
  at('wooden_stool_02', 'village_tree', 9, 6, 1, 1, { s: 2.4 }),
];
