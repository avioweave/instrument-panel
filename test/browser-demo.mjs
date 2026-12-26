// Browser smoke test for the demo page (headless Chromium via Playwright, SwiftShader is fine).
//   python3 -m http.server 8765 &   then   node test/browser-demo.mjs http://127.0.0.1:8765/ [out-dir]
// Checks: no page errors, gauges are drawn, the toy plane takes off with the keyboard, and the exact canvas the
// dashboard shows reaches two mock panels (each with its own gauge).
// require() honours NODE_PATH (ESM imports don't), so a shared Playwright install works: NODE_PATH=... node ...
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const url = process.argv[2] || 'http://127.0.0.1:8765/';
const out = process.argv[3] || '.';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(url);
await page.waitForFunction(() => window.demo, null, { timeout: 60000 });

const ui = await page.evaluate(() => ({
  connectVisible: !document.getElementById('panelControls').hidden,
  noUsbVisible: !document.getElementById('noUsb').hidden,
  gauges: document.querySelectorAll('#dashboard canvas').length,
}));
console.log('ui', JSON.stringify(ui));

// take off: full throttle, then pull back once fast enough
await page.focus('body');
await page.keyboard.down('KeyW');
await page.waitForFunction(() => window.demo.flight.airspeed > 58, null, { timeout: 120000 });
await page.keyboard.down('ArrowDown');
await page.waitForFunction(() => !window.demo.flight.onGround && window.demo.flight.altitude > 650, null, { timeout: 120000 });
await page.keyboard.up('ArrowDown');
await page.keyboard.down('ArrowRight');
await page.waitForTimeout(1500);
await page.keyboard.up('ArrowRight');
const f = await page.evaluate(() => { const f = window.demo.flight; return { kt: f.airspeed, alt: f.altitude, hdg: f.heading, roll: f.roll, onGround: f.onGround }; });
console.log('flight', JSON.stringify(f));
await page.screenshot({ path: `${out}/demo.png` });

// two mock panels driven by the same library, fed from the dashboard canvases
const panelCheck = await page.evaluate(async () => {
  const { FlightPanels, createMockPanels } = await import('./src/index.js');
  const bus = createMockPanels(2, { serials: ['LEFT-1', ''] });
  const panels = new FlightPanels({ usb: bus.usb, hid: bus.hid, minFrameMs: 0, drawPrompts: false });
  const a = await panels.connect(), b = await panels.connect();
  const d = window.demo.dashboard;
  window.demo.paused = true;
  d[0].gauge.draw(d[0].ctx, window.demo.flight); d[4].gauge.draw(d[4].ctx, window.demo.flight);
  a.drawCanvas(d[0].canvas); b.drawCanvas(d[4].canvas);
  await new Promise((r) => setTimeout(r, 300));
  const same = (mock, canvas) => {
    const img = canvas.getContext('2d').getImageData(0, 0, 320, 240).data;
    let diff = 0;
    for (const [x, y] of [[160, 120], [60, 60], [250, 200], [10, 10], [200, 40]]) {
      const p = mock.pixel(x, y), i = (y * 320 + x) * 4;
      diff += Math.abs(p[0] - img[i]) + Math.abs(p[1] - img[i + 1]) + Math.abs(p[2] - img[i + 2]);
    }
    return diff;
  };
  return { ids: [a.id, b.id], diffA: same(bus.panels[0], d[0].canvas), diffB: same(bus.panels[1], d[4].canvas), framesA: bus.panels[0].frames.length, framesB: bus.panels[1].frames.length };
});
console.log('panels', JSON.stringify(panelCheck));

// the real page UI with two pretend panels (?mock=1): one "Connect panel" click per panel links screen AND buttons
const page2 = await browser.newPage({ viewport: { width: 1200, height: 1400 } });
page2.on('pageerror', (e) => errors.push(String(e)));
await page2.goto(url + '?mock=1');
await page2.waitForFunction(() => window.demo, null, { timeout: 60000 });
await page2.click('#connect'); await page2.waitForTimeout(300); await page2.click('#connect');
await page2.waitForTimeout(500);
const step2Hidden = await page2.evaluate(() => document.getElementById('step2').hidden);
const ui2 = await page2.evaluate(async () => {
  const { panels, mock } = window.demo;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { ids: panels.panels.map((p) => p.id), screens: panels.panels.map((p) => p.userData.gauge) };
  out.linked = panels.panels.map((p) => p.buttonsConnected);
  mock.panels[0].turn('right', 2); mock.panels[0].press('S4');
  await wait(400);
  // copy the counts now: the input test keeps counting, and the knob turn further down would change them
  out.testA = { knobs: { ...panels.panels[0].userData.test.knobs }, last: panels.panels[0].userData.test.last };
  out.screenAfterPress = panels.panels[0].userData.gauge;            // still the input test (-1)
  mock.panels[0].release('S4');
  // mirror on the page == what the panel got. The mirror redraws at once; the panel gets at most one picture
  // every minFrameMs, so wait until the newest picture has been sent before comparing.
  const frame = panels.panels[0].frame;
  while (frame.pending || frame.sending) await wait(10);
  out.frameA = mock.panels[0].frames.length;
  const c = panels.panels[0].userData.mirror.getContext('2d').getImageData(0, 0, 320, 240).data;
  let diff = 0;
  for (const [x, y] of [[30, 125], [188, 40], [188, 144], [100, 160], [276, 160]]) { const p = mock.panels[0].pixel(x, y), i = (y * 320 + x) * 4; diff += Math.abs(p[0] - c[i]) + Math.abs(p[1] - c[i + 1]) + Math.abs(p[2] - c[i + 2]); }
  out.mirrorDiff = diff;
  // leave the test with UP + DOWN, then the right knob steps through screens; panel B keeps its own screen
  mock.panels[0].press('UP'); mock.panels[0].press('DOWN'); mock.panels[0].release('UP'); mock.panels[0].release('DOWN');
  mock.panels[0].turn('right', 1);
  out.after = panels.panels.map((p) => p.userData.gauge);
  out.leds = { a: { ...mock.panels[0].leds }, b: { ...mock.panels[1].leds } };
  return out;
});
console.log('ui2', JSON.stringify({ ...ui2, step2Hidden }));
await page2.screenshot({ path: `${out}/demo-mock.png`, fullPage: true });

// ?mock=strict: like Chrome when the first chooser uses up the click. "Connect panel" gets the screen, then the
// big "Step 2 of 2" button appears; one click on it links the buttons and it goes away.
const page3 = await browser.newPage({ viewport: { width: 1200, height: 1400 } });
page3.on('pageerror', (e) => errors.push(String(e)));
await page3.goto(url + '?mock=strict');
await page3.waitForFunction(() => window.demo, null, { timeout: 60000 });
const before = await page3.evaluate(() => document.getElementById('step2').hidden);
await page3.click('#connect'); await page3.waitForTimeout(400);
const mid = await page3.evaluate(() => ({ step2: !document.getElementById('step2').hidden, text: document.getElementById('step2').innerText,
  screens: window.demo.panels.panels.length, linked: window.demo.panels.panels.map((p) => p.buttonsConnected) }));
await page3.screenshot({ path: `${out}/demo-step2.png`, fullPage: true });
await page3.click('#connectButtons'); await page3.waitForTimeout(400);
const end = await page3.evaluate(() => ({ step2: !document.getElementById('step2').hidden, linked: window.demo.panels.panels.map((p) => p.buttonsConnected) }));
const mirrorPng = await page3.evaluate(() => window.demo.panels.panels[0].userData.mirror.toDataURL('image/png'));
(await import('node:fs')).writeFileSync(`${out}/input-test.png`, Buffer.from(mirrorPng.split(',')[1], 'base64'));
const strict = { before, mid, end };
console.log('strict', JSON.stringify(strict));
const ok3 = before === true && mid.step2 && mid.screens === 1 && mid.linked[0] === false && /Step 2 of 2/.test(mid.text) && !end.step2 && end.linked[0] === true;
console.log('errors', JSON.stringify(errors));
await browser.close();
const ok2 = ok3 && step2Hidden && ui2.ids.length === 2 && ui2.linked.every(Boolean) && ui2.testA.knobs.right === 2 && ui2.screenAfterPress === -1 && ui2.mirrorDiff === 0 && ui2.after[0] === 1 && ui2.after[1] === -1;
const ok = ok2 && ui.gauges === 7 && !f.onGround && f.alt > 650 && panelCheck.diffA === 0 && panelCheck.diffB === 0 && !errors.length;
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
