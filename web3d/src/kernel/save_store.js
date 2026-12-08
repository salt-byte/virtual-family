// 照 game/kernel/sim/save_store.gd 翻。
// Reads and writes a World as one JSON file.
// 和原版不同处：不用 FileAccess，改收一个 storage 对象 { read(path) -> string|null, write(path, text) -> bool }
// （node 里传 fs 包的，浏览器里传 localStorage 包的）。原版先写 path + ".tmp" 再改名，保证存坏不伤旧档；
// storage 只有 read/write，没法改名，所以这里直接写 path——要原子写就在 storage.write 里自己做（比如 node 里写 tmp 再 rename）。
// storage 参数可省，省了用 SaveStore.storage（调用方先设好）。
import { World } from './world.js';
import { WorldSave } from './world_save.js';
import * as gd from './gd.js';

export class SaveStore {
  static storage = null;

  static save(world, path, storage = SaveStore.storage) {
    let written = false;
    try {
      written = !!storage.write(path, JSON.stringify(world.to_dict()));
    } catch (e) {
      written = false;
    }
    return written;
  }

  // {world: World or null, error: "" | "missing" | "corrupt" | "version" | "pack_mismatch" | "pack_changed"}
  // ("pack_changed": the save names content this pack no longer has; see `WorldSave.restore`).
  static load(pack, path, storage = SaveStore.storage) {
    let text = null;
    try {
      text = storage.read(path);
    } catch (e) {
      text = null;
    }
    if (text === null || text === undefined) return { world: null, error: 'missing' };
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      return { world: null, error: 'corrupt' };
    }
    if (!gd.isDict(data)) return { world: null, error: 'corrupt' };
    const d = data;
    const v = gd.get(d, 'version', null);
    if (typeof v !== 'number') return { world: null, error: 'corrupt' };
    if (v !== World.SAVE_VERSION) return { world: null, error: 'version' };
    if (gd.get(d, 'pack_id', null) !== pack.id) return { world: null, error: 'pack_mismatch' };
    return WorldSave.restore(pack, d);
  }
}
