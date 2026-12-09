// fs.allow：布局直接读上一层 game/packs/ 里 Godot 的 JSON。
// cacheDir：node_modules 是指向 virtual-family 的软链，默认缓存会和那边共用同一个 .vite，
// 那边留下的半截预构建和锁会让这里的页面一直卡在加载。各用各的缓存。
export default { cacheDir: '.cache/vite', build: { target: 'esnext' }, server: { port: 5199, fs: { allow: ['..'] } } };
