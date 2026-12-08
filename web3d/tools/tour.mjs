// 一次加载拍多张（白天 10 点）：node tools/tour.mjs <url> <输出前缀> "x,z,zoom" ...
import puppeteer from 'puppeteer-core';
const [url, pre, ...views] = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=metal', '--window-size=1440,900'] });
const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 });
await p.goto(url, { waitUntil: 'load', timeout: 60000 });
await new Promise(r => setTimeout(r, 6000));
await p.evaluate(() => { window.__vf.clock = 10 * 60; });
let i = 0;
for (const v of views) {
  const [x, z, zoom] = v.split(',').map(Number);
  await p.evaluate((x, z, zoom) => { const { cam, controls } = window.__cam; controls.target.set(x, 0, z); cam.position.set(x + 30, 24.5, z + 30); cam.zoom = zoom; cam.updateProjectionMatrix(); controls.update(); window.__vf.clock = 10 * 60; }, x, z, zoom);
  await new Promise(r => setTimeout(r, 2500));
  await p.screenshot({ path: `${pre}_${i++}.png` });
}
setTimeout(() => process.exit(0), 500); b.close();
