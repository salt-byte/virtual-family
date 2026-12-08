// 富户大院（网址带 ?rich）的家具和摆设。贫寒农家用的还是 extras-qijia.js 的 EXTRAS，一项都没动。
//
// 两份清单：
//   RICH_STATIONS  富户的家具，按「房间里的米」摆：x, z 是物件中心离房间西北角多少米，w, d 是物件本地的宽、深（米，
//                  没转之前），ry 正面朝哪（0 朝南、90 朝东、180 朝北、270 朝西）。写了 type 的是人能用的家具，
//                  人用的位置在 plan-pack.js 的 spotsFor() 里；没写 type 的只是摆设（和 EXTRAS 一样，默认挡路）。
//                  model 是 public/models/<model>.glb（G 路在 Blender 建的富户家具，正面朝 +z、原点在底面中心）。
//   EXTRAS_RICH    下人干活的地方（灶间、柴房、井台、后院）和院外，沿用贫寒版 EXTRAS 里的那几间，格子写法不变。
//
// 摆的时候让挡路的东西正好占满整格：plan.js 把格子中心离物件 0.15 米以内的格子算占住，所以物件中心尽量落在格子中心
// 或格子边上，人用的位置（approach）落在旁边的空格子里。房间的格子图见每段开头。
import { EXTRAS } from './extras-qijia.js';

const M = 0.7;
const c = i => (i + 0.5) * M;                       // 第 i 格的中心（米）
const SZ = {                                        // 房间大小（米）
  hall: [10.5, 6.3], bedroom: [6.3, 6.3], west_room: [6.3, 6.3], side: [6.3, 6.3], study: [6.3, 7.7],
  yard: [17.5, 7.7], gate: [8.4, 6.3], veg_plot: [7.7, 6.3], threshing: [7.0, 6.3], pigsty: [6.3, 6.3],
};
const B = 0.15;                                     // 背面离墙中线（墙厚 0.2，内侧 0.1，再留一点缝）
// 靠北墙（正面朝南），x 是沿墙的中心
const n = (type, model, room, x, w, d, o = {}) => ({ type, model, room, x, z: B + d / 2, w, d, ry: 0, ...o });
// 靠南墙（正面朝北）
const s = (type, model, room, x, w, d, o = {}) => ({ type, model, room, x, z: SZ[room][1] - B - d / 2, w, d, ry: 180, ...o });
// 靠西墙（正面朝东），z 是沿墙的中心
const wl = (type, model, room, z, w, d, o = {}) => ({ type, model, room, x: B + d / 2, z, w, d, ry: 90, ...o });
// 靠东墙（正面朝西）
const e = (type, model, room, z, w, d, o = {}) => ({ type, model, room, x: SZ[room][0] - B - d / 2, z, w, d, ry: 270, ...o });
// 不靠墙
const at = (type, model, room, x, z, w, d, o = {}) => ({ type, model, room, x, z, w, d, ry: 0, ...o });
// 只有一个人站/蹲的位置、不摆东西（花园里转转、遛狗、打拳、逗猫、喂马）
const spot = (type, room, x, z, o = {}) => ({ type, model: null, room, x, z, w: 0.4, d: 0.4, ry: 0, block: false, ...o });

// 净房：卧房西南角（第 0–2 格 × 第 6–8 行）用一扇雕花屏风隔出来，里面一只浴桶靠西墙、踏脚凳朝东，人从东边跨进去。
// 屏风横在第 6 行，挡住从西门进来的视线；门都不在这一角（西门第 5 行、南门第 3 格）。
const bath = room => [
  { type: 'bath_barrel', model: 'qj_bath_barrel', room, x: B + 0.45, z: 5.55, w: 1.22, d: 0.9, ry: 90 },
  at(null, 'qj_screen_carved', room, 1.05, 4.55, 1.8, 0.45),
];

// 软装（不挡路、很矮或摆在别的家具上面的都写 block: false；y0 是相对屋里地面的高度）。
// 家具面高从模型量的：八仙桌 0.85、书案 0.82、梳妆台 0.78、茶几 0.7、石桌 0.79、绣墩 0.45，架子床床面 0.55。
const deco = (model, room, x, z, o = {}) => ({ type: null, model, room, x, z, w: 0.3, d: 0.3, ry: 0, block: false, ...o });
// 落地灯台（挡路，占一格；theme-qijia 自动给它加一点暖光）
const lamp = (room, x, z) => at(null, 'qj_oil_lamp', room, x, z, 0.28, 0.28);
// 架子床（靠西墙、床头朝北，床面占 z 0.13–2.27）床尾地上一口板箱，叠好的锦被搁在箱盖上。
// 原来锦被铺在床面南头，会压着躺下的人的脚，挪到床外。
const quilt = room => [
  at(null, 'qj_trunk', room, B + 0.75, 2.62, 0.94, 0.55),
  deco('qj_quilt_stack', room, B + 0.75, 2.62, { y0: 0.87, s: 0.95 }),
];
// 北墙上的山水挂轴（原点在底边中心，贴墙挂）
const scrollN = (room, x) => deco('qj_wall_scroll', room, x, 0.135, { y0: 0.9 });

const CHAIR = ['qj_taishi_chair', 0.62, 0.5], TEA = ['qj_side_table', 0.45, 0.45], BONSAI = ['qj_bonsai_stand', 0.45, 0.45];

export const RICH_STATIONS = [
  // ------------------------------------------------ 堂屋 hall 15×9 格（10.5×6.3 米）：南墙 6–7 格是正门，西墙、东墙第 5 行各一扇门。
  // 中轴（第 7 格，x 5.25）上：北墙条案、中堂画和对联，屋中间八仙桌配太师椅（饭也在这儿吃，五个座）。
  // 东西两墙成排的太师椅夹茶几（第 1、3 行坐人，第 2 行茶几），北墙两边博古架、条案两边花架盆景，东墙南头一架雕花屏风。
  n('long_altar', 'qj_long_altar', 'hall', 5.25, 2.2, 0.45),
  at(null, 'qj_scroll_couplets', 'hall', 5.25, 0.13, 1.8, 0.03, { y0: 1.1, block: false }),
  at('eight_table', 'qj_eight_table', 'hall', 5.25, c(4), 1.9, 1.9),
  n(null, BONSAI[0], 'hall', c(5), 0.45, 0.45), n(null, BONSAI[0], 'hall', c(9), 0.45, 0.45),
  n(null, 'qj_curio_shelf', 'hall', c(2), 1.4, 0.4), n(null, 'qj_curio_shelf', 'hall', c(12), 1.4, 0.4),
  at(null, 'antique_ceramic_vase_01', 'hall', 0.4, 0.4, 0.4, 0.4, { s: 1.6 }), at(null, 'antique_ceramic_vase_01', 'hall', 10.1, 0.4, 0.4, 0.4, { s: 1.6 }),
  wl('taishi_chair', CHAIR[0], 'hall', c(1), 0.62, 0.5), wl(null, TEA[0], 'hall', c(2), 0.45, 0.45), wl('taishi_chair', CHAIR[0], 'hall', c(3), 0.62, 0.5),
  e('taishi_chair', CHAIR[0], 'hall', c(1), 0.62, 0.5), e(null, TEA[0], 'hall', c(2), 0.45, 0.45), e('taishi_chair', CHAIR[0], 'hall', c(3), 0.62, 0.5),
  wl(null, 'qj_curio_shelf', 'hall', 5.5, 1.4, 0.4),
  e(null, 'qj_screen_carved', 'hall', 5.3, 1.8, 0.45),
  s(null, BONSAI[0], 'hall', c(4), 0.45, 0.45), s(null, BONSAI[0], 'hall', c(10), 0.45, 0.45),
  // 软装：八仙桌底下一块大栽绒地毯，桌上添一盘果子；八仙桌两边各一盏落地灯台（第 4、10 格 × 第 1 行）。
  deco('qj_rug_wool', 'hall', 5.25, c(4), { s: 1.25 }),
  deco('qj_fruit_plate', 'hall', 5.25 + 0.28, c(4) - 0.26, { y0: 0.85 }),
  lamp('hall', c(4), c(1)), lamp('hall', c(10), c(1)),

  // ------------------------------------------------ 正房 bedroom 9×9（老太爷、老夫人）：门在西墙第 5 行（堂屋）、东墙第 5 行（厢房）、南墙第 3 格（井台）。
  // 架子床靠西墙（第 0–2 格 × 第 0–2 行，床头朝北），上床的位置在第 3 格；北墙梳妆台（第 5–6 格）、顶箱柜（第 7–8 格），
  // 东墙脸盆架、衣架，南墙一把太师椅一张茶几。
  wl('canopy_bed', 'qj_canopy_bed', 'bedroom', 1.2, 2.1, 1.5),
  n('dresser', 'qj_dresser', 'bedroom', 4.2, 0.9, 0.9),
  n(null, 'qj_tall_cabinet', 'bedroom', 5.6, 1.1, 0.55),
  e(null, 'qj_washstand', 'bedroom', c(3), 0.5, 0.45),
  e(null, 'qj_clothes_rack', 'bedroom', 5.6, 1.0, 0.4),
  s('taishi_chair', CHAIR[0], 'bedroom', c(6), 0.62, 0.5), s(null, TEA[0], 'bedroom', c(5), 0.45, 0.45),
  s(null, 'qj_round_stool', 'bedroom', c(4), 0.38, 0.38),
  ...bath('bedroom'),
  // 软装：床尾叠好的锦被，床头（第 3 格 × 第 0 行）一盏落地灯台，北墙两扇窗之间一幅山水挂轴，梳妆台上一盆兰花，
  // 屋当中一块栽绒地毯，南墙太师椅东边一只梅瓶。
  ...quilt('bedroom'),
  lamp('bedroom', c(3), c(0)),
  scrollN('bedroom', 3.3),
  deco('qj_orchid', 'bedroom', 4.2 + 0.33, 0.42, { y0: 0.78, s: 0.8 }),
  deco('qj_rug_wool', 'bedroom', 3.4, 3.3, { s: 0.75, hue: [-2.25, 0.5] }),
  s(null, 'qj_plum_vase', 'bedroom', c(7), 0.3, 0.3),

  // ------------------------------------------------ 西屋 west_room 9×9（老爷、夫人）：门在东墙第 5 行（堂屋）、南墙第 3 格（院子）。
  // 架子床靠西墙，北墙梳妆台、顶箱柜，屋里一架绣架（第 6 格 × 第 5–6 行，夫人坐南边朝北绣），东墙脸盆架，西墙南头衣架。
  wl('canopy_bed', 'qj_canopy_bed', 'west_room', 1.2, 2.1, 1.5),
  n('dresser', 'qj_dresser', 'west_room', 4.2, 0.9, 0.9),
  n(null, 'qj_tall_cabinet', 'west_room', 5.6, 1.1, 0.55),
  at('embroidery_stand', 'qj_embroidery_stand', 'west_room', c(6), 4.2, 0.9, 1.0),
  e(null, 'qj_washstand', 'west_room', c(2), 0.5, 0.45),
  e(null, 'qj_clothes_rack', 'west_room', 5.6, 1.0, 0.4),
  ...bath('west_room'),
  // 软装：床尾锦被、床头灯台；绣架西边一个绣墩上搁着针线笸箩；梳妆台上一盆兰花，屋里一块小圆毯，东北角一只梅瓶。
  ...quilt('west_room'),
  lamp('west_room', c(3), c(0)),
  at(null, 'qj_round_stool', 'west_room', c(5), c(6), 0.38, 0.38),
  deco('qj_sewing_basket', 'west_room', c(5), c(6), { y0: 0.45 }),
  deco('qj_orchid', 'west_room', 4.2 + 0.33, 0.42, { y0: 0.78, s: 0.8 }),
  deco('qj_rug_round', 'west_room', 2.9, 3.0),
  at(null, 'qj_plum_vase', 'west_room', c(8), c(1), 0.3, 0.3),

  // ------------------------------------------------ 厢房 side 9×9（小少爷）：门在西墙第 5 行（正房）、南墙第 3 格（后院）。
  // 小床靠西墙（第 0–1 格 × 第 0–1 行），北墙顶箱柜、书架，屋中间一张棋桌（第 4–6 格 × 第 5 行，两边各一个绣墩），东墙脸盆架、衣架。
  wl('child_bed', 'qj_child_bed', 'side', 0.85, 1.4, 0.9),
  n(null, 'qj_tall_cabinet', 'side', 3.5, 1.1, 0.55),
  n(null, 'qj_bookshelf', 'side', 5.6, 1.2, 0.4),
  at('chess_table', 'qj_chess_table', 'side', c(5), c(5), 1.5, 0.7),
  e(null, 'qj_washstand', 'side', c(1), 0.5, 0.45),
  e(null, 'qj_clothes_rack', 'side', 5.6, 1.0, 0.4),
  ...bath('side'),
  // 软装：床前一块小圆毯，上面一个蒲团、一堆布老虎拨浪鼓风车（小少爷玩的地方）；顶箱柜和书架之间（第 6 格）一盏灯台。
  deco('qj_rug_round', 'side', 2.1, 2.5, { hue: [2.6, 0.7] }),
  deco('qj_cushion', 'side', 2.45, 2.75),
  deco('qj_toys', 'side', 1.85, 2.3, { ry: 20 }),
  lamp('side', c(6), c(0)),

  // ------------------------------------------------ 书房 study 9×11：门在东墙第 5 行（偏院）。
  // 北墙书案（老爷、老太爷坐太师椅朝北写字），南墙一张书案给小少爷（坐北朝南），西墙两架书架、南头两把太师椅夹茶几，
  // 东墙北头博古架、南头花架。
  n('study_desk', 'qj_study_desk', 'study', c(4), 1.6, 1.3),
  s('study_desk', 'qj_study_desk', 'study', c(4), 1.6, 1.3),
  wl(null, 'qj_bookshelf', 'study', 0.75, 1.2, 0.4), wl(null, 'qj_bookshelf', 'study', 2.05, 1.2, 0.4),
  e(null, 'qj_curio_shelf', 'study', 1.0, 1.4, 0.4),
  wl('taishi_chair', CHAIR[0], 'study', c(6), 0.62, 0.5), wl(null, TEA[0], 'study', c(7), 0.45, 0.45), wl('taishi_chair', CHAIR[0], 'study', c(8), 0.62, 0.5),
  e(null, BONSAI[0], 'study', c(9), 0.45, 0.45),
  e(null, 'antique_ceramic_vase_01', 'study', c(10), 0.4, 0.4, { s: 1.4 }),
  // 软装：两张书案的西头各一摞线装书，北书案东边一盏灯台；屋当中一块栽绒地毯（竖着铺）；西墙书架和太师椅之间一幅山水挂轴；
  // 东墙博古架南边一只梅瓶。
  deco('qj_book_stack', 'study', c(4) - 0.6, 0.5, { y0: 0.82 }),
  deco('qj_book_stack', 'study', c(4) + 0.6, 7.2, { y0: 0.82, ry: 180 }),
  lamp('study', c(6), c(0)),
  deco('qj_rug_wool', 'study', c(4), 3.85, { ry: 90, hue: [0.3, 0.75] }),
  deco('qj_wall_scroll', 'study', 0.135, 3.85, { y0: 0.9, ry: 90 }),
  at(null, 'qj_plum_vase', 'study', c(8), c(3), 0.3, 0.3),

  // ------------------------------------------------ 正院 yard 25×11：北边第 0–8 格靠西屋南墙（门在第 3 格），第 9–23 格靠堂屋南墙（门在 15–16 格），
  // 西墙第 3 行通灶间；14–17 格是通大门的石板路，空着。葡萄架（Godot 自带，19–22 格 × 第 5–6 行）留着。
  // 堂屋廊下两组太师椅夹茶几（9–11、20–22 格），堂屋门两边灯笼杆（13、18 格）和一对太平缸（养鱼，第 2 行）；
  // 西边一张棋桌（5–7 格 × 第 5 行）、一个鸟笼架（第 6 格 × 第 1 行）；葡萄架东边是逗猫的地方。
  n('taishi_chair', CHAIR[0], 'yard', c(9), 0.62, 0.5), n(null, TEA[0], 'yard', c(10), 0.45, 0.45), n('taishi_chair', CHAIR[0], 'yard', c(11), 0.62, 0.5),
  n('taishi_chair', CHAIR[0], 'yard', c(20), 0.62, 0.5), n(null, TEA[0], 'yard', c(21), 0.45, 0.45), n('taishi_chair', CHAIR[0], 'yard', c(22), 0.62, 0.5),
  at(null, 'qj_lantern_post', 'yard', c(13), c(0), 0.6, 0.6), at(null, 'qj_lantern_post', 'yard', c(18), c(0), 0.6, 0.6),
  at('fish_vat', 'qj_fish_vat', 'yard', c(13), c(2), 0.9, 0.9), at('fish_vat', 'qj_fish_vat', 'yard', c(18), c(2), 0.9, 0.9),
  at('chess_table', 'qj_chess_table', 'yard', c(6), c(5), 1.5, 0.7),
  at('birdcage', null, 'yard', c(6), c(1), 0.6, 0.6),
  spot('cat_play', 'yard', c(23), c(3)),
  at(null, BONSAI[0], 'yard', c(10), c(9), 0.45, 0.45), at(null, BONSAI[0], 'yard', c(21), c(9), 0.45, 0.45),
  at(null, 'potted_plant_01', 'yard', c(1), c(0), 0.5, 0.5), at(null, 'potted_plant_02', 'yard', c(8), c(0), 0.5, 0.5),
  // 花木：西屋窗下（4–5 格）、堂屋东头窗下（23–24 格）各一个砖砌花池；堂屋门两边（14、17 格）一对青花盆牡丹；
  // 石板路两边（12、19 格 × 第 8 行；出生点在 13–15 格 × 第 8–10 行，葡萄架南边第 7 行是坐架子底下的人走过去的地方，都别挡）一对石榴树大缸，和太平缸凑成「鱼缸石榴」。
  n(null, 'qj_flower_bed', 'yard', 3.5, 1.4, 0.7), n(null, 'qj_flower_bed', 'yard', 16.8, 1.4, 0.7),
  at(null, 'qj_flower_pot_peony', 'yard', c(14), c(0), 0.5, 0.5), at(null, 'qj_flower_pot_peony', 'yard', c(17), c(0), 0.5, 0.5),
  at(null, 'qj_pomegranate', 'yard', c(12), c(8), 0.8, 0.8), at(null, 'qj_pomegranate', 'yard', c(19), c(8), 0.8, 0.8),

  // ------------------------------------------------ 大门口 gate 12×9：院门在南墙 5–6 格。进门往北 2.8 米一道影壁（4–7 格 × 第 4–5 行），
  // 「福」字朝南对着进门的人，人从两边（第 3、8 格）绕进院子。石凳（Godot 自带，8–9 格 × 第 2 行）留着。
  at(null, 'qj_screen_wall', 'gate', 4.2, 3.5, 3.0, 0.6),

  // ------------------------------------------------ 花园 veg_plot 11×9（原来的菜园）：北边、西边敞着，东边篱笆上第 3 行是去牛棚马厩的门（第 9–10 格空着）。
  // 亭子（5–8 格 × 第 3–6 行，2.8×2.8 米，台阶朝南，第 7 行是上亭子的地方；外观主会话 src/pavilion.js），
  // 西南角假山（0–2 格 × 第 7–8 行），西边石桌石凳（1–3 格 × 第 2–4 行），北边鱼缸（第 6 格 × 第 1 行），
  // 四角花架盆景、花盆，两处转转的地方（亭子东边、亭子西南）。
  at('pavilion', null, 'veg_plot', 4.9, 3.5, 2.8, 2.8),
  at(null, 'qj_rockery', 'veg_plot', 1.2, 5.55, 1.6, 1.2),
  at('fish_vat', 'qj_fish_vat', 'veg_plot', c(6), c(1), 0.9, 0.9),
  at('stone_table_set', 'qj_stone_table_set', 'veg_plot', c(2), c(3), 1.6, 1.6),
  at(null, BONSAI[0], 'veg_plot', c(8), c(0), 0.45, 0.45), at(null, BONSAI[0], 'veg_plot', c(3), c(8), 0.45, 0.45),
  at(null, 'potted_plant_04', 'veg_plot', c(5), c(8), 0.5, 0.5), at(null, 'planter_pot_clay', 'veg_plot', c(10), c(8), 0.5, 0.5),
  at(null, 'potted_plant_01', 'veg_plot', c(0), c(0), 0.5, 0.5), at(null, 'potted_plant_02', 'veg_plot', c(10), c(0), 0.5, 0.5),
  // 石桌上一套茶具；亭子西北一盆牡丹，南边、假山北边各一盆菊花。
  deco('qj_tea_set', 'veg_plot', c(2), c(3), { y0: 0.79 }),
  at(null, 'qj_flower_pot_peony', 'veg_plot', c(4), c(0), 0.5, 0.5),
  at(null, 'qj_flower_pot_chrys', 'veg_plot', c(7), c(8), 0.38, 0.38), at(null, 'qj_flower_pot_chrys', 'veg_plot', c(0), c(6), 0.38, 0.38),
  spot('garden_walk', 'veg_plot', c(9), c(5), { face: -Math.PI / 2 }), spot('garden_walk', 'veg_plot', c(4), c(7), { face: Math.PI }),

  // ------------------------------------------------ 偏院 threshing 10×9（原来的晒场）：西墙第 3 行是书房的门；北边、东边敞着。
  // 南墙根一个兵器架、一条石凳，中间空地打拳、遛狗。
  s('weapon_rack', null, 'threshing', 3.5, 1.6, 0.4),
  s(null, 'qj_stone_bench', 'threshing', 6.0, 1.4, 0.5),
  at(null, 'potted_plant_04', 'threshing', c(0), c(8), 0.5, 0.5),
  at(null, 'qj_flower_pot_chrys', 'threshing', c(0), c(1), 0.38, 0.38), at(null, 'qj_flower_pot_chrys', 'threshing', c(0), c(5), 0.38, 0.38),   // 书房门两边一对菊花
  spot('taiji', 'threshing', c(4), c(4)),
  spot('dog_walk', 'threshing', c(7), c(6)),

  // ------------------------------------------------ 牛棚马厩 pigsty 9×9（原来的猪圈）：整块留给 H 路放牛马和棚子，这里只在进门（西边篱笆第 3 行）
  // 往里一格放一个喂马的人站的位置，不摆东西、不挡路。
  spot('feed_horse', 'pigsty', c(1), c(3), { face: Math.PI / 2 }),
];

// 下人干活的地方和院外照旧；院门口留两根灯笼杆，长凳、筐篓收走。
const KEEP = ['kitchen', 'woodshed', 'well', 'coop_run', 'bamboo_grove', 'riverside', 'field_ridge', 'hill_path', 'village_tree'];
export const EXTRAS_RICH = EXTRAS.filter(x => KEEP.includes(x.room) || (x.room === 'gate' && x.model === 'qj_lantern_post'));
