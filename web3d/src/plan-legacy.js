// The house both themes share: rooms, walls with doorways, furniture stations and the spots
// people use at them, and a grid for walking. Metres; x runs east 0..16, z runs south 0..20
// (the house is z 0..12, the garden in front of it z 12..20, nearest the camera).


const ROOMS = [
  { id: 'living', x0: 0, z0: 0, x1: 7, z1: 6 },
  { id: 'dining', x0: 7, z0: 0, x1: 11, z1: 6 },
  { id: 'kitchen', x0: 11, z0: 0, x1: 16, z1: 6 },
  { id: 'master', x0: 0, z0: 6, x1: 5, z1: 12 },
  { id: 'elders', x0: 5, z0: 6, x1: 9, z1: 12 },
  { id: 'child', x0: 9, z0: 6, x1: 12, z1: 12 },
  { id: 'bath', x0: 12, z0: 6, x1: 16, z1: 12 },
  { id: 'garden', x0: 0, z0: 12, x1: 16, z1: 20 },
];

// A wall on a grid line. `tall` walls are the two at the back; the rest are cut down so the
// camera sees in. doors: [from, to] gaps along the wall.
const WALLS = [
  { axis: 'z', at: 0, from: 0, to: 16, tall: true, doors: [] },
  { axis: 'x', at: 0, from: 0, to: 12, tall: true, doors: [] },
  { axis: 'z', at: 12, from: 0, to: 16, doors: [[2, 3], [7, 9], [13.5, 14.5]] },
  { axis: 'x', at: 16, from: 0, to: 12, doors: [] },
  { axis: 'z', at: 6, from: 0, to: 16, doors: [[3.5, 4.5], [6.5, 7.5], [10, 11], [13, 14]] },
  { axis: 'x', at: 5, from: 6, to: 12, doors: [] },
  { axis: 'x', at: 9, from: 6, to: 12, doors: [] },
  { axis: 'x', at: 12, from: 6, to: 12, doors: [] },
];

const rot = (ry, x, z) => [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
const R90 = Math.PI / 2;

// type, centre (x, z), footprint w (local x) by d (local z), ry turns local +z (the front,
// where people stand) to face that way. spots are local: p = [x, z], y = seat/mattress
// height, f = which way the person faces relative to the station, pose.
const STATIONS = [
  { type: 'sofa', x: 1.0, z: 3.0, w: 3.0, d: 1.0, ry: R90,
    spots: [-0.9, 0, 0.9].map(x => ({ p: [x, 0.05], y: 0.45, f: 0, pose: 'sit', ap: [x, 1.0] })) },
  { type: 'teatable', x: 2.75, z: 3.0, w: 1.3, d: 0.75, ry: R90, spots: [] },
  { type: 'tv', x: 6.0, z: 3.0, w: 2.2, d: 0.5, ry: -R90, spots: [] },
  { type: 'armchair', x: 3.0, z: 0.75, w: 0.95, d: 0.9, ry: 0,
    spots: [{ p: [0, 0.05], y: 0.45, f: 0, pose: 'sit', ap: [0, 1.0] }] },
  { type: 'shelf', x: 5.0, z: 0.3, w: 1.6, d: 0.45, ry: 0, spots: [] },
  { type: 'dining', x: 9.0, z: 3.0, w: 2.2, d: 1.1, ry: 0,
    spots: [
      ...[-0.55, 0.55].map(x => ({ p: [x, -0.85], y: 0.47, f: 0, pose: 'sit', ap: [x, -1.6] })),
      ...[-0.55, 0.55].map(x => ({ p: [x, 0.85], y: 0.47, f: Math.PI, pose: 'sit', ap: [x, 1.6] })),
      { p: [1.45, 0], y: 0.47, f: -R90, pose: 'sit', ap: [2.1, 0] },
    ] },
  { type: 'counter', x: 13.5, z: 0.4, w: 4.6, d: 0.7, ry: 0,
    spots: [-1.2, 0.6].map(x => ({ p: [x, 0.75], y: 0, f: Math.PI, pose: 'work', ap: [x, 0.95] })) },
  { type: 'island', x: 13.3, z: 3.2, w: 2.2, d: 0.95, ry: 0,
    spots: [{ p: [0, -0.8], y: 0, f: 0, pose: 'work', ap: [0, -1.0] }] },
  { type: 'fridge', x: 15.6, z: 2.6, w: 0.85, d: 0.7, ry: -R90, spots: [] },
  { type: 'bed', x: 1.1, z: 9.0, w: 1.9, d: 2.2, ry: R90,
    spots: [-0.45, 0.45].map(x => ({ p: [x, -0.15], y: 0.55, f: 0, pose: 'lie', ap: [x * 3.0, 0.4] })) },
  { type: 'wardrobe', x: 1.2, z: 6.4, w: 1.6, d: 0.6, ry: 0, spots: [] },
  { type: 'bed', x: 6.1, z: 9.6, w: 1.8, d: 2.2, ry: R90,
    spots: [-0.45, 0.45].map(x => ({ p: [x, -0.15], y: 0.55, f: 0, pose: 'lie', ap: [x * 3.0, 0.4] })) },
  { type: 'armchair', x: 8.3, z: 11.3, w: 0.95, d: 0.9, ry: Math.PI,
    spots: [{ p: [0, 0.05], y: 0.45, f: 0, pose: 'sit', ap: [0, 1.0] }] },
  { type: 'smallbed', x: 9.95, z: 10.6, w: 1.0, d: 1.9, ry: R90,
    spots: [{ p: [0, -0.1], y: 0.5, f: 0, pose: 'lie', ap: [-0.1, 1.0] }] },
  { type: 'desk', x: 11.55, z: 7.6, w: 1.2, d: 0.6, ry: -R90,
    spots: [{ p: [0, 0.6], y: 0.45, f: Math.PI, pose: 'desk', ap: [0, 1.1] }] },
  { type: 'tub', x: 15.15, z: 10.2, w: 1.7, d: 0.85, ry: -R90,
    spots: [{ p: [0, 0], y: 0.18, f: 0, pose: 'bathe', ap: [0, 1.0] }] },
  { type: 'basin', x: 13.0, z: 11.6, w: 1.0, d: 0.5, ry: Math.PI,
    spots: [{ p: [0, 0.65], y: 0, f: Math.PI, pose: 'work', ap: [0, 0.9] }] },
  { type: 'pool', x: 7.5, z: 16.8, w: 7.0, d: 3.4, ry: 0,
    spots: [[-2.2, -0.2], [0.4, 0.5], [2.4, -0.4]].map(([x, z]) => ({ p: [x, z], y: 0, f: 0, pose: 'swim', ap: [x, -2.1], edge: [x, -2.0] })) },
  { type: 'lounger', x: 13.2, z: 16.2, w: 0.75, d: 1.9, ry: Math.PI,
    spots: [{ p: [0, 0.2], y: 0.4, f: 0, pose: 'lie', ap: [0.8, 0] }] },
  { type: 'lounger', x: 14.5, z: 16.2, w: 0.75, d: 1.9, ry: Math.PI,
    spots: [{ p: [0, 0.2], y: 0.4, f: 0, pose: 'lie', ap: [0.8, 0] }] },
];


export const legacy = () => ({ id: 'legacy', W: 16, D: 20, HOUSE_D: 12, CELL: 0.5, ROOMS, WALLS, STATIONS });
