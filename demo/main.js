// main.js - wires the demo together: keyboard -> toy plane -> 3D view + gauges -> panel(s).
import { makeWorld } from './world.js';
import { makePlaneModel, makeFlight, stepFlight, placeModel } from './plane.js';
import { GAUGES, WIDTH, HEIGHT } from './gauges.js';
import { drawClock } from './clock.js';
import { FlightPanels } from '../src/index.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- 3D world and plane
const world = makeWorld($('view'));
const model = makePlaneModel();
world.scene.add(model);
const flight = makeFlight();

// ---------------------------------------------------------------- the screens
// Everything the panel can show. The six gauges come first (buttons S1-S6 pick them); after them a clock, which is
// here to prove the panel is just a small colour screen: draw whatever you like.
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
const panels = new FlightPanels();
const support = FlightPanels.support();

// The Connect buttons only appear where the browser can actually talk to USB devices.
if (support.usb && support.secure) {
  $('panelControls').hidden = false;
  $('connect').onclick = () => panels.connect().catch(showError);
  $('connectButtons').hidden = !support.hid;
  $('connectButtons').onclick = () => panels.connectButtons().catch(showError);
  // Panels allowed on an earlier visit come back by themselves, no chooser needed.
  panels.reconnect().catch(showError);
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

// Each panel gets its own row in the page: its id (so you can label the real panel), a gauge picker, and status.
panels.addEventListener('connect', (e) => {
  const panel = e.detail.panel;
  panel.userData.gauge = panels.panels.indexOf(panel) % SCREENS.length;   // second panel starts on a different gauge
  const row = document.createElement('div');
  row.className = 'panelRow';
  row.innerHTML = `<b></b> shows <select></select> <span class="status"></span>`;
  row.querySelector('b').textContent = `Panel “${panel.id}”`;
  const select = row.querySelector('select');
  SCREENS.forEach((g, i) => select.add(new Option(g.name, i)));
  select.value = panel.userData.gauge;
  select.onchange = () => showGauge(panel, +select.value);
  panel.userData.row = row; panel.userData.select = select;
  $('panelList').append(row);
  updateRow(panel);
  log(`panel “${panel.id}” connected`);

  panel.addEventListener('button', (ev) => onButton(panel, ev.detail));
  panel.addEventListener('knob', (ev) => onKnob(panel, ev.detail));
  panel.addEventListener('error', (ev) => log(`panel “${panel.id}”: ${ev.detail.message}`));
});
panels.addEventListener('buttons', (e) => { updateRow(e.detail.panel); log(`panel “${e.detail.panel.id}”: buttons and knobs linked`); });
panels.addEventListener('pairing', (e) => { log(`press ${e.detail.button} on the panel whose screen says so (panel “${e.detail.panel.id}”)`); });
panels.addEventListener('disconnect', (e) => { e.detail.panel.userData.row?.remove(); log(`panel “${e.detail.panel.id}” disconnected`); });

function updateRow(panel) {
  panel.userData.row.querySelector('.status').textContent = panel.buttonsConnected ? 'knobs + buttons linked' : 'screen only (click “Connect knobs & buttons”)';
}

function showGauge(panel, index) {
  panel.userData.gauge = (index + SCREENS.length) % SCREENS.length;
  panel.userData.select.value = panel.userData.gauge;
  // light the LED of the button that picks the gauge on screen, and both arrows (there is always a next/previous)
  panel.setLeds({ 1: false, 2: false, 3: false, 4: false, 5: false, 6: false, [panel.userData.gauge + 1]: true, 7: true, 8: true });
}

// Default controls:  S1-S6 pick a gauge,  right knob or UP/DOWN = next/previous gauge,
// left knob = adjust the gauge on screen (heading bug on Heading, altimeter setting on Altimeter).
function onButton(panel, { control, pressed }) {
  if (!pressed) return;
  log(`panel “${panel.id}”: ${control}`);
  if (/^S[1-6]$/.test(control)) showGauge(panel, +control[1] - 1);
  if (control === 'UP') showGauge(panel, panel.userData.gauge - 1);
  if (control === 'DOWN') showGauge(panel, panel.userData.gauge + 1);
}

function onKnob(panel, { knob, delta }) {
  log(`panel “${panel.id}”: ${knob} knob ${delta > 0 ? 'clockwise ↻' : 'counter-clockwise ↺'}`);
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
      if (!panel.userData.pairButton) panel.drawCanvas(dashboard[panel.userData.gauge].canvas);
    }
  }
  // highlight the gauges some panel is showing
  dashboard.forEach((d, i) => d.box.classList.toggle('onPanel', panels.panels.some((p) => p.userData.gauge === i)));

  $('readout').textContent = `${Math.round(flight.airspeed)} kt · ${Math.round(flight.altitude)} ft · heading ${String(Math.round(flight.heading)).padStart(3, '0')}° · throttle ${Math.round(flight.throttle * 100)}%` + (flight.onGround ? ' · on the ground' : '');
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// for tests and curious developers: window.demo.flight, window.demo.panels
window.demo = { flight, panels, dashboard };
