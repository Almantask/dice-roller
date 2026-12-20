// Headless screenshots of the dice roller, for checking a stage without the browser pane.
// Copy into <worktree>/tests/tmp/ (gitignored) and run from the worktree root:
//   node tests/tmp/shot.mjs <url> <outPrefix> [--times 0.4,1.2,3] [--mobile] [--no-roll]
//                            [--drag x0,y0,x1,y1] [--hold 0.6]
// Loads the page, then either clicks the roll button (default) or, with --drag, drags the canvas
// from (x0,y0) to (x1,y1) in CSS pixels and releases after --hold seconds. Screenshots are taken at
// each time in --times (seconds after the roll starts), plus one right after load as <outPrefix>-load.png.
// Console errors are printed at the end.
import { chromium } from 'playwright';

const argv = process.argv.slice(2);
const url = argv[0];
const out = argv[1];
const flag = (name) => argv.includes(name);
const opt = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : fallback;
};
if (!url || !out) {
  console.error('usage: node shot.mjs <url> <outPrefix> [--times 0.4,1.2,3] [--mobile] [--no-roll] [--drag x0,y0,x1,y1] [--hold 0.6]');
  process.exit(1);
}
const times = opt('--times', '0.5,1.5,4').split(',').map(Number);
const mobile = flag('--mobile');
const browser = await chromium.launch({
  channel: process.env.SHOT_CHANNEL ?? 'msedge',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({
  viewport: mobile ? { width: 375, height: 812 } : { width: 1024, height: 768 },
  deviceScaleFactor: 1,
  hasTouch: mobile,
  isMobile: mobile,
});
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(3500);
await page.screenshot({ path: `${out}-load.png` });

if (!flag('--no-roll')) {
  const drag = opt('--drag', null);
  if (drag) {
    const [x0, y0, x1, y1] = drag.split(',').map(Number);
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) await page.mouse.move(x0 + ((x1 - x0) * i) / 20, y0 + ((y1 - y0) * i) / 20);
    await page.waitForTimeout(Number(opt('--hold', '0.6')) * 1000);
    await page.screenshot({ path: `${out}-drawn.png` });
    await page.mouse.up();
  } else {
    await page.getByRole('button', { name: /MESTI VISUS|CAST ALL|ROLL ALL/i }).first().click();
  }
  const start = Date.now();
  for (const t of times) {
    const wait = t * 1000 - (Date.now() - start);
    if (wait > 0) await page.waitForTimeout(wait);
    await page.screenshot({ path: `${out}-${t}s.png` });
  }
}
console.log(errors.length ? `console errors:\n${errors.join('\n')}` : 'no console errors');
await browser.close();
