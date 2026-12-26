// Run with:  node --test test/
// Everything here runs against the mock panel (src/mock.js); no hardware or browser needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FlightPanels, createMockPanels, createMockPanel, initCmd, imageCmd, ledCmd, clearCmd, toHex, rgbaToPanel, decodeEdges, reportMask,
  IMAGE_BYTES, WIDTH, HEIGHT,
} from '../src/index.js';

// ---- byte-exact headers, compared with USB captures published by EasyNetDev (Saitek-FIP README / fip.h)
test('command headers match the captured bytes', () => {
  assert.equal(toHex(initCmd()), '00000000000000000000000000000000000000000000000a0000000000000000000000000000000000000000');
  assert.equal(toHex(imageCmd()), '0000000000000001000384000000000000000000000000060000000000000000000000000000000000000000');
  assert.equal(toHex(ledCmd(7, true)), '0000000000000001000000000000000000000000000000180000000000000007000000010000000000000000');
  assert.equal(toHex(ledCmd(3, false)), '0000000000000001000000000000000000000000000000180000000000000003000000000000000000000000');
  assert.equal(toHex(clearCmd()), '0000000000000001000000000000000000000000000000130000000000000000000000000000000000000000');
});

test('canvas RGBA becomes BGR with rows bottom-up', () => {
  const rgba = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  rgba.set([255, 10, 20, 255], 0);                            // top-left pixel, reddish
  rgba.set([1, 2, 3, 255], ((HEIGHT - 1) * WIDTH) * 4);       // bottom-left pixel
  const out = rgbaToPanel(rgba);
  assert.equal(out.length, IMAGE_BYTES);
  const topLeft = (HEIGHT - 1) * WIDTH * 3;                   // top row is stored last
  assert.deepEqual([...out.slice(topLeft, topLeft + 3)], [20, 10, 255]);
  assert.deepEqual([...out.slice(0, 3)], [3, 2, 1]);
  const noFlipRgb = rgbaToPanel(rgba, undefined, { flip: false, rgb: true });
  assert.deepEqual([...noFlipRgb.slice(0, 3)], [255, 10, 20]);
});

test('button bits: rising edges only, knobs can be reversed', () => {
  assert.equal(reportMask(new Uint8Array([0x01, 0x08])), 0x0108);
  assert.deepEqual(decodeEdges(0, 0x0100), ['S1']);
  assert.deepEqual(decodeEdges(0x0100, 0x0100), []);                 // held: no repeat
  assert.deepEqual(decodeEdges(0, 0x0008), ['RIGHT_CW']);
  assert.deepEqual(decodeEdges(0, 0x0008, true), ['RIGHT_CCW']);
  assert.deepEqual(decodeEdges(0, 0x4000 | 0x2000).sort(), ['LEFT_CCW', 'S6']);
});

function img(color) {
  const d = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let i = 0; i < d.length; i += 4) d.set([...color, 255], i);
  return { width: WIDTH, height: HEIGHT, data: d };
}
const settle = (ms = 20) => new Promise((r) => setTimeout(r, ms));

test('connect, send pictures (newest wins, duplicates skipped), LEDs, close', async () => {
  const mock = createMockPanel();
  const panels = new FlightPanels({ usb: mock.usb, hid: mock.hid, minFrameMs: 0 });
  const seen = [];
  panels.addEventListener('connect', (e) => seen.push(e.detail.panel.id));
  const panel = await panels.connect();
  assert.ok(panel.displayConnected);
  assert.deepEqual(seen, ['MOCK1']);                               // id = USB serial number
  assert.equal(mock.commands[0].request, 0x0a);                     // init first
  assert.equal(mock.state.cleared, 1);

  panel.drawCanvas(img([255, 0, 0]));
  panel.drawCanvas(img([0, 255, 0]));                               // replaces the red one if it is still waiting
  panel.drawCanvas(img([0, 0, 255]));
  await settle(50);
  assert.deepEqual(mock.pixel(5, 5), [0, 0, 255]);                  // the newest picture always arrives
  assert.ok(mock.frames.length <= 2, `frames ${mock.frames.length}`);
  const n = mock.frames.length;
  assert.equal(panel.drawCanvas(img([0, 0, 255])), false);          // identical: skipped
  await settle();
  assert.equal(mock.frames.length, n);

  await panel.setLed(1, true); await panel.setLed(1, true);         // second call is a no-op
  assert.equal(mock.commands.filter((c) => c.request === 0x18).length, 1);
  await panel.setLeds({ 7: true, 8: false });
  assert.deepEqual(mock.leds, { 1: true, 7: true, 8: false });

  await panels.closeAll();
  assert.ok(!panel.displayConnected);
  assert.equal(mock.leds[1], false);                                // LEDs off on the way out
});

test('pictures are spaced by minFrameMs', async () => {
  const mock = createMockPanel();
  const panel = await new FlightPanels({ usb: mock.usb, hid: mock.hid, minFrameMs: 120 }).connect();
  const t0 = Date.now();
  panel.drawCanvas(img([1, 1, 1])); await settle(10);
  panel.drawCanvas(img([2, 2, 2]));
  while (mock.frames.length < 2 && Date.now() - t0 < 2000) await settle(10);
  assert.equal(mock.frames.length, 2);
  assert.ok(Date.now() - t0 >= 110, `second picture after ${Date.now() - t0} ms`);
});

test('buttons and knobs arrive as events (one panel links automatically)', async () => {
  const mock = createMockPanel();
  const panels = new FlightPanels({ usb: mock.usb, hid: mock.hid });
  const panel = await panels.connect();
  const ev = [];
  panel.addEventListener('button', (e) => ev.push(`${e.detail.control}:${e.detail.pressed ? 'down' : 'up'}`));
  panel.addEventListener('knob', (e) => ev.push(`${e.detail.knob}${e.detail.delta > 0 ? '+' : '-'}`));
  await panels.connectButtons(); await settle();
  assert.ok(panel.buttonsConnected);
  mock.click('S3');
  mock.turn('right', 2); mock.turn('left', -1);
  mock.click('UP');
  assert.deepEqual(ev, ['S3:down', 'S3:up', 'right+', 'right+', 'left-', 'UP:down', 'UP:up']);
  panel.reverseKnobs = true; ev.length = 0;
  mock.turn('right', 1);
  assert.deepEqual(ev, ['right-']);
});

test('reconnect() reopens panels the site was already allowed to use, without a chooser', async () => {
  const mock = createMockPanel();
  const first = new FlightPanels({ usb: mock.usb, hid: mock.hid });
  assert.equal((await first.reconnect()).length, 0);                // nothing allowed yet
  await first.connect(); await first.connectButtons(); await settle(); await first.closeAll();
  const again = new FlightPanels({ usb: mock.usb, hid: mock.hid });
  const list = await again.reconnect(); await settle();
  assert.equal(list.length, 1);
  assert.ok(list[0].displayConnected && list[0].buttonsConnected);
});

test('helpful errors: no WebUSB, failed open, blocked HID, unplug', async () => {
  await assert.rejects(new FlightPanels({ usb: null, hid: null }).connect(), /no WebUSB/);
  const bad = createMockPanel({ failOpen: true });
  await assert.rejects(new FlightPanels({ usb: bad.usb, hid: bad.hid }).connect(), /Could not open the panel/);
  const blocked = createMockPanel({ blockHid: true });
  await assert.rejects(new FlightPanels({ usb: blocked.usb, hid: blocked.hid }).connectButtons(), /No device chosen/);
  const mock = createMockPanel();
  const panels = new FlightPanels({ usb: mock.usb, hid: mock.hid });
  const gone = [];
  panels.addEventListener('disconnect', (e) => gone.push(e.detail.panel.id));
  const panel = await panels.connect(); await panels.connectButtons(); await settle();
  mock.unplug(); await settle();
  assert.ok(!panel.displayConnected && !panel.buttonsConnected);
  assert.deepEqual(gone, ['MOCK1']);
  assert.equal(panels.panels.length, 0);
  assert.equal(panel.drawCanvas(img([0, 0, 0])), false);            // drawing while unplugged is a harmless no-op
});

test('a panel that never replies times out instead of hanging', async () => {
  const mock = createMockPanel({ silent: true });
  const t0 = Date.now();
  const panel = await new FlightPanels({ usb: mock.usb, hid: mock.hid }).connect();   // init/clear time out, connect still finishes
  assert.ok(panel.displayConnected);
  assert.ok(Date.now() - t0 < 5000);
  await assert.rejects(panel.command(ledCmd(1, true), null, 'led'), /no reply/);
});

// ---------------------------------------------------------------- two panels at once
test('two panels: separate ids, pictures, LEDs; buttons linked one panel at a time by "press any button"', async () => {
  const bus = createMockPanels(2, { serials: ['A100', ''] });       // the second panel has no serial number
  const panels = new FlightPanels({ usb: bus.usb, hid: bus.hid, minFrameMs: 0 });
  const a = await panels.connect();
  const b = await panels.connect();
  assert.equal(a.id, 'A100');
  assert.equal(b.id, 'panel 2');                                    // no serial: connection order
  assert.equal(panels.panels.length, 2);

  // pictures and LEDs go only to their own panel
  a.drawCanvas(img([255, 0, 0])); b.drawCanvas(img([0, 0, 255]));
  await a.setLed(2, true); await b.setLed(5, true);
  await settle(50);
  assert.deepEqual(bus.panels[0].pixel(10, 10), [255, 0, 0]);
  assert.deepEqual(bus.panels[1].pixel(10, 10), [0, 0, 255]);
  assert.deepEqual(bus.panels[0].leds, { 2: true });
  assert.deepEqual(bus.panels[1].leds, { 5: true });

  // both button devices arrive; neither screen knows which is its own, so the screens ask one at a time
  const prompts = [];
  panels.addEventListener('pairing', (e) => prompts.push(`${e.detail.panel.id}:${e.detail.button} ${e.detail.index}/${e.detail.total}`));
  await panels.connectButtons(); await panels.connectButtons(); await settle();
  assert.deepEqual(prompts, ['A100:any 1/2']);
  assert.ok(!a.buttonsConnected && !b.buttonsConnected);
  assert.equal(a.userData.pairButton, 'ANY'); assert.equal(b.userData.pairButton, 'WAIT');
  // the user presses any button on the first physical panel (its screen asks), then on the second
  bus.panels[0].click('S4'); await settle();
  assert.deepEqual(prompts, ['A100:any 1/2', 'panel 2:any 2/2']);
  bus.panels[1].turn('left', 1); await settle();
  assert.ok(a.buttonsConnected && b.buttonsConnected);
  assert.equal(a.hidDevice, bus.panels[0].hidDevice);
  assert.equal(b.hidDevice, bus.panels[1].hidDevice);

  // knobs now report to the right panel only
  const ev = [];
  a.addEventListener('knob', (e) => ev.push(`${e.detail.panel.id} ${e.detail.knob}${e.detail.delta}`));
  b.addEventListener('knob', (e) => ev.push(`${e.detail.panel.id} ${e.detail.knob}${e.detail.delta}`));
  bus.panels[1].turn('right', 1); bus.panels[0].turn('left', -1);
  assert.deepEqual(ev, ['panel 2 right1', 'A100 left-1']);

  // unplugging one leaves the other working
  bus.panels[0].unplug(); await settle();
  assert.deepEqual(panels.panels.map((p) => p.id), ['panel 2']);
  b.drawCanvas(img([0, 255, 0])); await settle(30);
  assert.deepEqual(bus.panels[1].pixel(0, 0), [0, 255, 0]);
});

test('two panels reconnect after a reload, each with its own id', async () => {
  const bus = createMockPanels(2);
  const before = new FlightPanels({ usb: bus.usb, hid: bus.hid });
  await before.connect(); await before.connect(); await before.closeAll();
  const after = new FlightPanels({ usb: bus.usb, hid: bus.hid });
  assert.equal((await after.permittedDevices()).length, 2);
  const list = await after.reconnect();
  assert.deepEqual(list.map((p) => p.id), ['MOCK1', 'MOCK2']);
});

// ---------------------------------------------------------------- input test screen
import { createInputTest } from '../src/index.js';

// a pretend 2D canvas context that just records text, so the screen can be checked without a browser
function fakeCtx() {
  const texts = [];
  return new Proxy({ texts }, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'fillText') return (s) => texts.push(String(s));
      return () => {};
    },
    set() { return true; },
  });
}

test('input test screen follows buttons, knobs and LEDs', async () => {
  const mock = createMockPanel();
  const panels = new FlightPanels({ usb: mock.usb, hid: mock.hid, minFrameMs: 0 });
  const panel = await panels.connect(); await panels.connectButtons(); await settle();
  const screen = createInputTest(panel);
  let changes = 0;
  screen.onChange = () => changes++;
  mock.press('S2');
  assert.ok(screen.held.has('S2'));
  assert.equal(screen.last, 'S2 button: pressed, light on');       // each press switches its own LED
  mock.release('S2');
  mock.turn('right', 3); mock.turn('left', -2);
  assert.deepEqual(screen.knobs, { left: -2, right: 3 });
  assert.equal(screen.last, 'Left knob: -1 (counter-clockwise)');
  assert.ok(changes >= 8);
  await panel.setLed(4, true);
  mock.press('UP'); mock.press('DOWN');
  assert.ok(screen.wantsExit);
  const ctx = fakeCtx();
  screen.draw(ctx);
  assert.ok(ctx.texts.includes('+3') && ctx.texts.includes('-2'));
  assert.ok(ctx.texts.some((s) => s.startsWith('LEDs 1-8') && s.includes('○ ● ○ ● ○ ○ ● ●')));
  await settle();
  assert.deepEqual(mock.leds, { 2: true, 4: true, 7: true, 8: true });   // the real panel got the light commands
  mock.release('UP'); mock.press('UP');                                   // pressing again turns it off
  assert.equal(panel.leds.get(7), false);
  assert.ok(ctx.texts.includes(`INPUT TEST · ${panel.id}`));
});

// Layout as on the real panel: S1-S6 down the left, then along the bottom: left knob, UP over DOWN, right knob.
import { INPUT_TEST_LAYOUT } from '../src/index.js';

test('input test layout: UP/DOWN stacked between the knobs, labels clear of the exit hint', () => {
  const at = {};                                   // text -> [x, y] where it was drawn
  const ctx = new Proxy({}, {
    get(_, key) { return key === 'fillText' ? (s, x, y) => { at[String(s).trim()] = [x, y]; } : () => {}; },
    set() { return true; },
  });
  createInputTest(null).draw(ctx);
  const L = INPUT_TEST_LAYOUT;
  const [upX, upY] = at['▲ UP'], [dnX, dnY] = at['▼ DN'];
  const [leftX, leftLabelY] = at.LEFT, [rightX, rightLabelY] = at.RIGHT;
  // knobs bottom left / bottom right, arrows in the middle between them, UP above DOWN in one column
  assert.ok(leftX < upX && upX < rightX, `UP x ${upX} not between knobs ${leftX}..${rightX}`);
  assert.ok(Math.abs(upX - (leftX + rightX) / 2) < 12, 'arrows centred between the knobs');
  assert.ok(Math.abs(upX - dnX) < 1 && upY < dnY, 'UP stacked above DOWN');
  assert.ok(L.up.x > L.leftKnob.x + L.leftKnob.r && L.up.x + L.up.w < L.rightKnob.x - L.rightKnob.r, 'arrow boxes do not touch the knobs');
  assert.ok(L.down.y + L.down.h > L.leftKnob.y - L.leftKnob.r && L.up.y < L.leftKnob.y + L.leftKnob.r, 'arrows share the knob row');
  assert.ok(L.leftKnob.y > 120 && L.rightKnob.y === L.leftKnob.y, 'knobs on one row in the lower half');
  // S1-S6 in the left column, top to bottom, left of everything else
  const s = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'].map((n) => at[n]);
  s.forEach(([x, y], i) => { assert.ok(x < L.leftKnob.x - L.leftKnob.r); if (i) assert.ok(y > s[i - 1][1]); });
  // knob labels (11 px) end at least 8 px above the exit hint (10 px)
  const hintY = at['hold UP + DOWN together to leave this screen'][1];
  assert.equal(hintY, L.exitHintY);
  for (const y of [leftLabelY, rightLabelY, L.down.y + L.down.h]) assert.ok(y + 6 + 8 <= hintY - 5, `label at ${y} too close to hint`);
  assert.ok(L.rightKnob.x + L.rightKnob.r <= 320, 'right knob fits on screen');
});

// ---------------------------------------------------------------- one Connect button for the whole panel
test('connectPanel: one click opens both choosers and links the buttons', async () => {
  const mock = createMockPanel();
  const panels = new FlightPanels({ usb: mock.usb, hid: mock.hid });
  const { panel, buttons } = await panels.connectPanel(); await settle();
  assert.equal(buttons, 'linked');
  assert.ok(panel.displayConnected && panel.buttonsConnected && !panels.buttonsMissing);
  const ev = [];
  panel.addEventListener('knob', (e) => ev.push(e.detail.knob + e.detail.delta));
  mock.turn('left', 1);
  assert.deepEqual(ev, ['left1']);
});

test('connectPanel: Chrome refuses the second chooser -> needs-click, then Step 2 links the buttons', async () => {
  const mock = createMockPanel({ oneChooserPerClick: true });
  const panels = new FlightPanels({ usb: mock.usb, hid: mock.hid });
  mock.userClick();                                              // the "Connect panel" click
  const { panel, buttons } = await panels.connectPanel();
  assert.equal(buttons, 'needs-click');
  assert.ok(panel.displayConnected && !panel.buttonsConnected);
  assert.ok(panels.buttonsMissing, 'page should show the Step 2 button');
  await assert.rejects(panels.connectButtons(), { name: 'SecurityError' });   // without a new click: refused
  mock.userClick();                                              // the "Step 2 of 2" click
  await panels.connectButtons(); await settle();
  assert.ok(panel.buttonsConnected && !panels.buttonsMissing);
  // later visit: both halves come back from getDevices() with no click at all
  await panels.closeAll();
  const again = new FlightPanels({ usb: mock.usb, hid: mock.hid });
  const list = await again.reconnect(); await settle();
  assert.equal(list.length, 1);
  assert.ok(list[0].displayConnected && list[0].buttonsConnected && !again.buttonsMissing);
});

test('connectPanel: an expired click is detected up front; buttons allowed earlier link without a chooser', async () => {
  const mock = createMockPanel();
  const panels = new FlightPanels({ usb: mock.usb, hid: mock.hid });
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { userActivation: { isActive: false } }, configurable: true });
  try {
    const r = await panels.connectPanel();
    assert.equal(r.buttons, 'needs-click');
  } finally { if (nav) Object.defineProperty(globalThis, 'navigator', nav); else delete globalThis.navigator; }
  await panels.connectButtons(); await settle(); await panels.closeAll();
  // the screen permission alone is asked again (e.g. the site was reset), the buttons were already allowed
  const again = new FlightPanels({ usb: mock.usb, hid: mock.hid });
  const r2 = await again.connectPanel(); await settle();
  assert.equal(r2.buttons, 'linked');
  // the buttons chooser closed without a pick, and no HID at all
  const blocked = createMockPanel({ blockHid: true });
  assert.equal((await new FlightPanels({ usb: blocked.usb, hid: blocked.hid }).connectPanel()).buttons, 'skipped');
  const noHid = createMockPanel();
  assert.equal((await new FlightPanels({ usb: noHid.usb, hid: null }).connectPanel()).buttons, 'unsupported');
});

test('connectPanel with two panels: each click adds one whole panel', async () => {
  const bus = createMockPanels(2, { serials: ['L', 'R'] });
  const panels = new FlightPanels({ usb: bus.usb, hid: bus.hid });
  const a = await panels.connectPanel(); await settle();
  const prompts = [];
  panels.addEventListener('pairing', (e) => prompts.push(e.detail));
  const b = await panels.connectPanel(); await settle();
  // the second panel is never linked by guess: its screen asks for a press first
  assert.deepEqual([a.buttons, b.buttons], ['linked', 'pairing']);
  assert.equal(prompts.length, 1); assert.equal(prompts[0].panel, b.panel);
  bus.panels[1].click('UP'); await settle();
  assert.equal(a.panel.hidDevice, bus.panels[0].hidDevice);
  assert.equal(b.panel.hidDevice, bus.panels[1].hidDevice);
});

test('forget(): panel closes, permission is dropped, reconnect finds nothing, Connect works again', async () => {
  const mock = createMockPanel();
  const panels = new FlightPanels({ usb: mock.usb, hid: mock.hid });
  const { panel } = await panels.connectPanel(); await settle();
  const gone = [];
  panels.addEventListener('disconnect', (e) => gone.push(e.detail.panel));
  await panels.forget(panel);
  assert.deepEqual(gone, [panel]);
  assert.equal(panels.panels.length, 0);
  assert.ok(!panel.displayConnected && !panel.buttonsConnected);
  assert.equal((await mock.usb.getDevices()).length, 0);
  assert.equal((await mock.hid.getDevices()).length, 0);
  const again = await panels.connectPanel(); await settle();
  assert.equal(again.buttons, 'linked');
});

test('Step 2: picking the buttons of a panel that is already linked gives a clear message', async () => {
  const mock = createMockPanels(2);
  const panels = new FlightPanels({ usb: mock.usb, hid: mock.hid });
  const first = await panels.connectPanel(); await settle();
  assert.equal(first.buttons, 'linked');
  await panels.connect(); await settle();
  const linkedHid = first.panel.hidDevice;
  const real = mock.hid.requestDevice;
  mock.hid.requestDevice = async () => [linkedHid];          // the user picks the wrong one of two same-named rows
  await assert.rejects(panels.connectButtons(), /already belong to panel .*pick the other one/);
  assert.ok(panels.buttonsMissing);                           // Step 2 stays up
  mock.hid.requestDevice = real;
  await panels.connectButtons(); await settle();
  assert.ok(!panels.buttonsMissing);
});

test('pairAgain(): crossed buttons are unlinked and re-linked one panel at a time', async () => {
  const bus = createMockPanels(2);
  const panels = new FlightPanels({ usb: bus.usb, hid: bus.hid });
  const a = await panels.connect(); const b = await panels.connect(); await settle();
  // cross them on purpose: A's screen gets B's buttons and the other way round
  await panels._link(a, bus.panels[1].hidDevice); await panels._link(b, bus.panels[0].hidDevice); await settle();
  const prompts = [];
  panels.addEventListener('pairing', (e) => prompts.push([e.detail.panel, e.detail.button]));
  panels.pairAgain(); await settle();
  assert.equal(prompts.length, 1); assert.equal(prompts[0][0], a);   // one screen at a time
  assert.ok(!a.buttonsConnected && !b.buttonsConnected);
  bus.panels[0].click('S6'); await settle();    // any button on physical panel A, whose screen asks
  assert.equal(prompts.length, 2); assert.equal(prompts[1][0], b);
  bus.panels[1].click('S1'); await settle();
  assert.equal(a.hidDevice, bus.panels[0].hidDevice);
  assert.equal(b.hidDevice, bus.panels[1].hidDevice);
});

test('forgetAll(): crossed two-panel mess -> clean slate, next Connect asks for screen and buttons again', async () => {
  const bus = createMockPanels(2);
  const panels = new FlightPanels({ usb: bus.usb, hid: bus.hid });
  const a = await panels.connect(); const b = await panels.connect(); await settle();
  await panels._link(a, bus.panels[1].hidDevice); await panels._link(b, bus.panels[0].hidDevice); await settle();
  await panels.forgetAll();
  assert.equal(panels.panels.length, 0);
  assert.equal((await bus.usb.getDevices()).length, 0);
  assert.equal((await bus.hid.getDevices()).length, 0);
  let hidAsked = 0; const real = bus.hid.requestDevice;
  bus.hid.requestDevice = async (o) => { hidAsked++; return real(o); };
  const again = await panels.connectPanel(); await settle();
  assert.equal(hidAsked, 1);
  assert.equal(again.buttons, 'linked');
});

test('second panel: picking its buttons never links by guess; pressing on the wrong panel links nothing', async () => {
  const bus = createMockPanels(2, { serials: ['L', 'R'] });
  const panels = new FlightPanels({ usb: bus.usb, hid: bus.hid });
  const a = await panels.connectPanel(); await settle();
  const prompts = [];
  panels.addEventListener('pairing', (e) => prompts.push(e.detail));
  const b = await panels.connectPanel(); await settle();
  bus.panels[0].click('S2'); await settle();      // wrong panel (already linked to A): ignored
  assert.ok(!b.panel.buttonsConnected);
  assert.equal(a.panel.hidDevice, bus.panels[0].hidDevice);
  bus.panels[1].click('S2'); await settle();      // right panel
  assert.equal(b.panel.hidDevice, bus.panels[1].hidDevice);
});

test('eight panels (more than S1-S6): each links in turn with "press any button"', async () => {
  const n = 8;
  const bus = createMockPanels(n);
  const panels = new FlightPanels({ usb: bus.usb, hid: bus.hid });
  const screens = [];
  for (let i = 0; i < n; i++) screens.push(await panels.connect());
  const prompts = [];
  panels.addEventListener('pairing', (e) => prompts.push(e.detail.panel));
  for (let i = 0; i < n; i++) await panels.connectButtons();
  await settle();
  for (let i = 0; i < n; i++) {
    assert.equal(prompts[i], screens[i]);                     // screen i is the one asking now
    bus.panels[i].click(['S1', 'DOWN', 'S6'][i % 3]); await settle();
  }
  screens.forEach((s, i) => assert.equal(s.hidDevice, bus.panels[i].hidDevice));
  assert.ok(!panels.buttonsMissing);
});
