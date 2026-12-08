// fs.allow：布局直接读上一层 game/packs/ 里 Godot 的 JSON。
export default { build: { target: 'esnext' }, server: { port: 5199, fs: { allow: ['..'] } } };
