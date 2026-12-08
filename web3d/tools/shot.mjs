// Headless screenshot of the dev page: node tools/shot.mjs <out.png> [js to run before] [wait ms]
import puppeteer from 'puppeteer-core';
const [out, js = '', wait = '4000'] = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: 'new', args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=metal', '--window-size=1440,900'] });
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 900 });
p.on('console', m => { if (/error|warn/i.test(m.type())) console.log('[console]', m.type(), m.text().slice(0, 300)); });
p.on('pageerror', e => console.log('[pageerror]', e.message));
await p.goto(process.env.SHOT_URL || 'http://localhost:5199/', { waitUntil: 'load', timeout: 60000 });   // SHOT_URL=http://localhost:5199/?rich 拍富户模式
await new Promise(r => setTimeout(r, 1500));
if (js) console.log('[js]', await p.evaluate(js));
await new Promise(r => setTimeout(r, +wait));
console.log('[backend]', await p.evaluate(() => document.querySelector('#backend')?.textContent + ' ' + document.querySelector('#fps')?.textContent + ' ' + document.querySelector('#clock')?.textContent));
await p.screenshot({ path: out });
await b.close();
