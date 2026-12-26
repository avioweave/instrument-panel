// main.js - wires the demo together: keyboard -> toy plane -> 3D view + gauges -> panel(s).
import { makeWorld } from './world.js';
import { makePlaneModel, makeFlight, stepFlight, placeModel } from './plane.js';
import { GAUGES, WIDTH, HEIGHT } from './gauges.js';
import { drawClock } from './clock.js';
import { FlightPanels, createInputTest, createMockPanels, drawPairingScreen } from '../src/index.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- 3D world and plane
const world = makeWorld($('view'));
const model = makePlaneModel();
world.scene.add(model);
const flight = makeFlight();

// ---------------------------------------------------------------- the screens
// Everything the panel can show. The six gauges come first (buttons S1-S6 pick them); after them a clock, which is
// here to prove the panel is just a small color screen: draw whatever you like.
const SCREENS = [...GAUGES, { name: 'Clock', draw: drawClock }];

// ---------------------------------------------------------------- the dashboard: one 320x240 canvas per screen
// These canvases are what you see on screen AND what goes to the panel, so the two always match.
const dashboard = SCREENS.map((gauge, i) => {
  const box = document.createElement('figure');
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH; canvas.height = HEIGHT;
  const button = i < 6 ? `S${i + 1} · ` : 'knob · ';
  canvas.title = gauge.name;
  const caption = document.createElement('figcaption');
  caption.textContent = button + gauge.name;
  box.append(canvas, caption);
  $('dashboard').append(box);
  return { gauge, canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }), box };
});

// ---------------------------------------------------------------- keyboard
const keys = new Set();
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'SELECT') return;
  keys.add(e.code);
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();   // don't scroll the page
  if (e.code === 'KeyR') Object.assign(flight, makeFlight());                // R = start over on the runway
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const held = (...codes) => codes.some((c) => keys.has(c));
function readControls() {
  return {
    throttle: (held('KeyW') ? 1 : 0) - (held('KeyS') ? 1 : 0),
    // like a control yoke: pull back (arrow down) to raise the nose, push forward (arrow up) to lower it
    pitch: (held('ArrowDown') ? 1 : 0) - (held('ArrowUp') ? 1 : 0),
    roll: (held('ArrowRight') ? 1 : 0) - (held('ArrowLeft') ? 1 : 0),
  };
}

// ---------------------------------------------------------------- the panel(s)
// Add ?mock=1 to the address to try everything with two pretend panels (no hardware needed); &panels=8 for eight.
// ?mock=strict behaves like Chrome when a click is used up by the first chooser (shows the Step 2 button).
const params = new URLSearchParams(location.search);
const mockMode = params.get('mock');
const mockCount = Math.max(1, Math.min(32, +params.get('panels') || 2));
const mock = mockMode !== null ? createMockPanels(mockCount, { serials: ['MOCK-A', ''], oneChooserPerClick: mockMode === 'strict' }) : null;
const panels = new FlightPanels(mock ? { usb: mock.usb, hid: mock.hid } : {});
const support = mock ? { usb: true, hid: true, secure: true } : FlightPanels.support();

// The Connect button only appears where the browser can actually talk to USB devices.
// One click asks for the whole panel: first the screen and LEDs, then the buttons and knobs. If the browser won't
// show the second window without another click, the big "Step 2 of 2" button appears for that click.
let connecting = false;
function updateStep2() { $('step2').hidden = connecting || !panels.buttonsMissing; }
if (support.usb && support.secure) {
  $('panelControls').hidden = false;
  $('connect').onclick = async () => {
    mock?.userClick();                                  // pretend panels: a click is a fresh "user activation"
    connecting = true;
    try {
      const { buttons } = await panels.connectPanel();
      if (buttons === 'needs-click' || buttons === 'skipped') log('one more click: allow the knobs & buttons (step 2)');
    } catch (e) { showError(e); }
    connecting = false;
    updateStep2();
  };
  $('connectButtons').onclick = () => { mock?.userClick(); panels.connectButtons().catch(showError).finally(updateStep2); };
  // Buttons on the wrong screen? Pair again: every screen shows a number, turn a knob to it, press any button.
  $('pairAgain').onclick = () => { panels.pairAgain(); updateStep2(); showDialing(); };
  // Still stuck? Forget every panel (and the browser's permission for it) and connect again, one at a time.
  $('forgetAll').onclick = () => panels.forgetAll().then(() => log('all panels forgotten: click Connect panel to start over')).catch(showError).finally(() => { updateStep2(); showDialing(); });
  // Panels allowed on an earlier visit (screen and buttons) come back by themselves, no clicks needed.
  panels.reconnect().catch(showError).finally(updateStep2);
} else {
  $('noUsb').hidden = false;
}

function showError(err) {
  if (err?.name === 'NotFoundError') return;          // the user closed the chooser without picking: not an error
  log(`⚠ ${err.message || err}`);
}

function log(text) {
  const li = document.createElement('li');
  li.textContent = `${new Date().toLocaleTimeString()}  ${text}`;
  $('log').prepend(li);
  while ($('log').children.length > 40) $('log').lastChild.remove();
}

// Each panel gets its own row in the page: its id (so you can label the real panel), a screen picker, a status line,
// and a mirror of its input test screen. A new panel starts on the input test, so you can check every button and
// knob right away; the page mirror works even if the panel's own screen stays dark.
const INPUT_TEST = -1;     // the screen picker's value for the input test

panels.addEventListener('connect', (e) => {
  const panel = e.detail.panel;
  const row = document.createElement('div');
  row.className = 'panelRow';
  row.innerHTML = `<b></b> shows <select></select> <button class="forget">Disconnect &amp; forget</button> <span class="status"></span><br><canvas width="320" height="240" class="mirror"></canvas>`;
  row.querySelector('.forget').onclick = () => panels.forget(panel).catch(showError).finally(updateStep2);
  row.querySelector('b').textContent = `Panel “${panel.id}”`;
  const select = row.querySelector('select');
  select.add(new Option('Input test', INPUT_TEST));
  SCREENS.forEach((g, i) => select.add(new Option(g.name, i)));
  select.onchange = () => showGauge(panel, +select.value);
  const mirror = row.querySelector('canvas');
  panel.userData.row = row; panel.userData.select = select;
  panel.userData.mirror = mirror; panel.userData.mirrorCtx = mirror.getContext('2d', { willReadFrequently: true });
  panel.userData.test = createInputTest(panel);
  panel.userData.test.onChange = () => drawInputTest(panel);   // redraw the moment something is pressed
  $('panelList').append(row);
  showGauge(panel, INPUT_TEST);
  updateRow(panel);
  log(`panel “${panel.id}” connected`);

  panel.addEventListener('button', (ev) => onButton(panel, ev.detail));
  panel.addEventListener('knob', (ev) => onKnob(panel, ev.detail));
  panel.addEventListener('error', (ev) => log(`panel “${panel.id}”: ${ev.detail.message}`));
});
panels.addEventListener('buttons', (e) => { updateRow(e.detail.panel); updateStep2(); showDialing(); log(`panel “${e.detail.panel.id}”: buttons and knobs linked`); });
panels.addEventListener('pairing', (e) => { updateRow(e.detail.panel); showDialing(); log(`panel “${e.detail.panel.id}” shows number ${e.detail.number}: on that panel, turn a knob until its own screen turns yellow and says TARGET (dial ${e.detail.number}), then press any button`); });
panels.addEventListener('dial', (e) => { showDialing(); log(`buttons dial ${e.detail.value}` + (e.detail.target ? ` (panel “${e.detail.target.id}”)` : ' (already linked: turn on)')); });
panels.addEventListener('disconnect', (e) => { e.detail.panel.userData.row?.remove(); updateStep2(); showDialing(); log(`panel “${e.detail.panel.id}” disconnected`); });

function updateRow(panel) {
  const n = panel.userData.pairNumber;
  panel.userData.row.querySelector('.status').textContent = panel.buttonsConnected ? 'knobs + buttons linked'
    : n ? `pairing: number ${n} (turn a knob on this panel to ${n}, then press any button)`
      : 'screen only (click “Step 2 of 2: allow knobs & buttons”)';
  panel.userData.mirror.hidden = panel.userData.gauge !== INPUT_TEST && !n;
  if (panel.userData.gauge === INPUT_TEST) drawInputTest(panel);
}

// While pairing: what every waiting set of buttons is dialing, and the pairing screens mirrored on the page.
function showDialing() {
  const list = panels.dialing;
  $('dialing').hidden = !list.length;
  $('dialing').textContent = list.length === 1 ? `Dialing: ${list[0].value}`
    : `Dialing: ${list.map((d, i) => `buttons ${i + 1} → ${d.value}`).join(' · ')}`;
  const lit = panels.lastDial && panels.dials.get(panels.lastDial);
  for (const p of panels.panels) {
    if (!p.userData.pairNumber) continue;
    p.userData.mirror.hidden = false;
    drawPairingScreen(p.userData.mirrorCtx, { number: p.userData.pairNumber, highlighted: lit === p.userData.pairNumber, dialing: list.map((d) => d.value), id: p.id });
    updateRow(p);
  }
}

// Draw the input test on the page mirror, and send that same canvas to the panel.
function drawInputTest(panel) {
  if (panel.userData.gauge !== INPUT_TEST || panel.userData.pairNumber) return;
  panel.userData.test.draw(panel.userData.mirrorCtx);
  panel.drawCanvas(panel.userData.mirror);
}

function showGauge(panel, index) {
  panel.userData.gauge = index === INPUT_TEST ? INPUT_TEST : (index + SCREENS.length) % SCREENS.length;
  panel.userData.select.value = panel.userData.gauge;
  panel.userData.mirror.hidden = panel.userData.gauge !== INPUT_TEST && !panel.userData.pairNumber;
  // light the LED of the button that picks the gauge on screen, and both arrows (there is always a next/previous)
  const leds = { 1: false, 2: false, 3: false, 4: false, 5: false, 6: false, 7: true, 8: true };
  if (panel.userData.gauge >= 0 && panel.userData.gauge < 6) leds[panel.userData.gauge + 1] = true;
  if (panel.userData.gauge === INPUT_TEST) { leds[7] = false; leds[8] = false; }
  panel.setLeds(leds).then(() => drawInputTest(panel));
}

// Default controls:  S1-S6 pick a gauge,  right knob or UP/DOWN = next/previous screen,
// left knob = adjust the gauge on screen (heading bug on Heading, altimeter setting on Altimeter).
// On the input test every control only lights up; hold UP + DOWN together to leave it.
function onButton(panel, { control, pressed }) {
  log(`panel “${panel.id}”: ${control} ${pressed ? 'pressed' : 'released'}`);
  if (panel.userData.gauge === INPUT_TEST) {
    if (panel.userData.test.wantsExit) showGauge(panel, 0);
    return;
  }
  if (!pressed) return;
  if (/^S[1-6]$/.test(control)) showGauge(panel, +control[1] - 1);
  if (control === 'UP') showGauge(panel, panel.userData.gauge - 1);
  if (control === 'DOWN') showGauge(panel, panel.userData.gauge + 1);
}

function onKnob(panel, { knob, delta }) {
  log(`panel “${panel.id}”: ${knob} knob ${delta > 0 ? '+1 clockwise ↻' : '-1 counter-clockwise ↺'}`);
  if (panel.userData.gauge === INPUT_TEST) return;
  if (knob === 'right') { showGauge(panel, panel.userData.gauge + delta); return; }
  const name = SCREENS[panel.userData.gauge].name;
  if (name === 'Heading') flight.headingBug = ((flight.headingBug + delta - 1) % 360 + 360) % 360 + 1;
  if (name === 'Altimeter') flight.baro = Math.round((flight.baro + delta * 0.01) * 100) / 100;
}

// ---------------------------------------------------------------- the loop
let last = performance.now();
let lastPanelSend = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);   // cap dt so a hidden tab doesn't make the plane jump
  last = now;

  stepFlight(flight, readControls(), dt);
  placeModel(model, flight);
  world.resize();
  world.follow(model);
  world.renderer.render(world.scene, world.camera);

  for (const d of dashboard) d.gauge.draw(d.ctx, flight);

  // Hand each panel the canvas of the gauge it shows. The library skips pictures while the previous one is still
  // on its way (a full picture takes a while over USB), so ten offers a second are plenty.
  if (now - lastPanelSend > 100) {
    lastPanelSend = now;
    for (const panel of panels.panels) {
      if (panel.userData.pairNumber) continue;                    // the pairing screen (big number) is showing
      if (panel.userData.gauge === INPUT_TEST) drawInputTest(panel);   // keeps the knob glow fading
      else panel.drawCanvas(dashboard[panel.userData.gauge].canvas);
    }
  }
  if (panels.pairTotal) showDialing();             // keep the page copy of the pairing screens up to date
  // highlight the gauges some panel is showing
  dashboard.forEach((d, i) => d.box.classList.toggle('onPanel', panels.panels.some((p) => p.userData.gauge === i)));

  $('readout').textContent = `${Math.round(flight.airspeed)} kt · ${Math.round(flight.altitude)} ft · heading ${String(Math.round(flight.heading)).padStart(3, '0')}° · throttle ${Math.round(flight.throttle * 100)}%` + (flight.onGround ? ' · on the ground' : '');
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// for tests and curious developers: window.demo.flight, window.demo.panels
window.demo = { flight, panels, dashboard, mock };
