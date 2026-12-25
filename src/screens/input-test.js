// screens/input-test.js - a setup and debugging screen: a simple picture of the panel's controls that lights up
// the moment you press a button or turn a knob.
//
//   const test = createInputTest(panel);          // listens to the panel's buttons and knobs
//   test.onChange = () => redraw();                // called on every press / turn, so the page can redraw at once
//   test.draw(ctx);                                // paint it on any 320x240 canvas (page mirror or panel screen)
//
// Show the same canvas on the page and on the panel: even if the panel's screen stays dark, the page mirror tells
// you whether the buttons and knobs reach the browser.
//
// The layout follows the hardware: S1-S6 run down the left edge of the screen (each with an LED), the up/down page
// buttons (LEDs 7 and 8) and two knobs. Each knob is a single ring: the panel reports one pair of bits per knob
// (clockwise / counter-clockwise), with no separate inner and outer ring.

const BUTTON_ORDER = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'];
const NICE = { LEFT: 'Left knob', RIGHT: 'Right knob', UP: 'Up button', DOWN: 'Down button' };

export function createInputTest(panel = null) {
  const test = {
    held: new Set(),                     // buttons held down right now
    knobs: { left: 0, right: 0 },        // clicks counted since connect (+ = clockwise)
    lastTurn: { left: 0, right: 0 },     // direction of the latest click, shown as an arrow
    flash: { left: 0, right: 0 },        // time of the latest click, so the knob glows briefly
    last: 'Press a button or turn a knob',
    lastMask: 0,
    reports: 0,
    leds: null,                          // Map of LED index -> on (taken from the panel)
    onChange: null,
    panel: null,
    /** true while UP and DOWN are both held: apps use it as "leave the input test" */
    get wantsExit() { return this.held.has('UP') && this.held.has('DOWN'); },

    attach(p) {
      this.panel = p;
      this.leds = p.leds;
      p.addEventListener('input', (e) => { this.lastMask = e.detail.mask; this.reports++; this.onChange?.(); });
      p.addEventListener('button', (e) => {
        const { control, pressed } = e.detail;
        if (pressed) this.held.add(control); else this.held.delete(control);
        this.last = `${NICE[control] || control + ' button'}: ${pressed ? 'pressed' : 'released'}`;
        this.onChange?.();
      });
      p.addEventListener('knob', (e) => {
        const { knob, delta } = e.detail;
        this.knobs[knob] += delta;
        this.lastTurn[knob] = delta;
        this.flash[knob] = Date.now();
        this.last = `${NICE[knob.toUpperCase()]}: ${delta > 0 ? '+1 (clockwise)' : '-1 (counter-clockwise)'}`;
        this.onChange?.();
      });
      return this;
    },

    draw(ctx) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#0b0f14';
      ctx.fillRect(0, 0, 320, 240);
      const led = (i) => !!this.leds?.get(i);

      // S1-S6 down the left edge, where the real buttons sit next to the screen
      BUTTON_ORDER.forEach((name, i) => {
        drawButton(ctx, 6, 8 + i * 38, 44, 26, name, this.held.has(name), led(i + 1));
      });
      // up / down page buttons, top right
      drawButton(ctx, 262, 8, 52, 26, '▲ UP', this.held.has('UP'), led(7));
      drawButton(ctx, 262, 40, 52, 26, '▼ DN', this.held.has('DOWN'), led(8));
      // the two knobs, bottom left and bottom right of the centre area
      const now = Date.now();
      drawKnob(ctx, 105, 166, 'LEFT', this.knobs.left, this.lastTurn.left, now - this.flash.left < 250);
      drawKnob(ctx, 225, 166, 'RIGHT', this.knobs.right, this.lastTurn.right, now - this.flash.right < 250);

      // title, last event, raw report and LED state in the middle
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#8b98a5'; ctx.font = '600 12px system-ui, sans-serif';
      ctx.fillText(`INPUT TEST${this.panel ? ' · ' + this.panel.id : ''}`, 160, 14);
      ctx.fillStyle = '#ffd166'; ctx.font = '600 14px system-ui, sans-serif';
      ctx.fillText(this.last, 160, 44, 200);
      ctx.fillStyle = '#9fd2ff'; ctx.font = '500 11px ui-monospace, monospace';
      ctx.fillText(`raw 0x${this.lastMask.toString(16).padStart(4, '0')} · reports ${this.reports}`, 160, 70);
      const ledText = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => (led(i) ? '●' : '○')).join(' ');
      ctx.fillText(`LEDs 1-8  ${ledText}`, 160, 90);
      ctx.fillStyle = '#5d6b78'; ctx.font = '500 10px system-ui, sans-serif';
      ctx.fillText('hold UP + DOWN together to leave this screen', 160, 228);
      if (this.panel && !this.panel.buttonsConnected) {
        ctx.fillStyle = '#ff8c6a'; ctx.font = '600 11px system-ui, sans-serif';
        ctx.fillText('buttons not linked yet: click “Connect knobs & buttons”', 160, 112, 200);
      }
      ctx.restore();
    },
  };
  if (panel) test.attach(panel);
  return test;
}

function drawButton(ctx, x, y, w, h, label, down, ledOn) {
  ctx.fillStyle = down ? '#ffd166' : '#1f2a36';
  ctx.strokeStyle = down ? '#fff' : '#3a4756';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 5); ctx.fill(); ctx.stroke();
  ctx.fillStyle = down ? '#000' : '#e6edf3';
  ctx.font = '700 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2 + (ledOn !== undefined ? 4 : 0), y + h / 2);
  // the button's LED: a small dot on its left
  ctx.fillStyle = ledOn ? '#7dff6a' : '#24303c';
  ctx.beginPath(); ctx.arc(x + 8, y + h / 2, 3.5, 0, 2 * Math.PI); ctx.fill();
}

function drawKnob(ctx, cx, cy, name, count, lastDir, glowing) {
  const r = 34;
  ctx.fillStyle = glowing ? '#3b5d80' : '#1f2a36';
  ctx.strokeStyle = glowing ? '#ffd166' : '#3a4756';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
  // a pointer that moves one notch (15 degrees) per click, so you can watch it turn
  const a = -Math.PI / 2 + count * (Math.PI / 12);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r * 0.35, cy + Math.sin(a) * r * 0.35); ctx.lineTo(cx + Math.cos(a) * r * 0.85, cy + Math.sin(a) * r * 0.85); ctx.stroke();
  ctx.lineCap = 'butt';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#e6edf3'; ctx.font = '700 15px system-ui, sans-serif';
  ctx.fillText(`${count > 0 ? '+' : ''}${count}`, cx, cy + 2);
  ctx.fillStyle = '#8b98a5'; ctx.font = '600 11px system-ui, sans-serif';
  ctx.fillText(`${name} ${lastDir > 0 ? '↻' : lastDir < 0 ? '↺' : ''}`, cx, cy + r + 10);
}
