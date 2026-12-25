// Browser smoke test for the demo page (headless Chromium via Playwright, SwiftShader is fine).
//   python3 -m http.server 8765 &   then   node test/browser-demo.mjs http://127.0.0.1:8765/ [out-dir]
// Checks: no page errors, gauges are drawn, the toy plane takes off with the keyboard, and the exact canvas the
// dashboard shows reaches two mock panels (each with its own gauge).
import { chromium } from 'playwright';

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
console.log('errors', JSON.stringify(errors));
await browser.close();
const ok = ui.gauges === 7 && !f.onGround && f.alt > 650 && panelCheck.diffA === 0 && panelCheck.diffB === 0 && !errors.length;
console.log(ok ? 'PASS' : 'FAIL');
process.exit(ok ? 0 : 1);
