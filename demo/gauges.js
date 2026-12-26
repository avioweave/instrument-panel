// gauges.js - the six classic flight instruments.
//
// Each gauge is ONE function that paints a whole 320 x 240 canvas (the size of the panel's screen).
// The page shows these canvases as the on-screen dashboard, and the very same canvas is sent to the panel,
// so the panel always shows exactly what you see on screen.
//
// Every function gets the canvas 2D context and a `flight` object with plain numbers:
//   airspeed (knots), pitch and roll (degrees), altitude (feet), verticalSpeed (feet per minute),
//   heading (degrees, 0 = north), turnRate (degrees per second), slip (-1 left .. +1 right),
//   headingBug (degrees), baro (altimeter setting, inches of mercury)

export const WIDTH = 320;
export const HEIGHT = 240;

// The round dial sits in the middle of the screen; R is its radius in pixels.
const CX = 160, CY = 120, R = 110;
const DEG = Math.PI / 180;

// ---------------------------------------------------------------- small drawing helpers

// Black screen, dark round face, and a title in the corner. Every gauge starts with this.
function startGauge(ctx, title) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = '#1b1f24';
  ctx.beginPath(); ctx.arc(CX, CY, R + 6, 0, 2 * Math.PI); ctx.fill();
  ctx.fillStyle = '#0c0e10';
  ctx.beginPath(); ctx.arc(CX, CY, R, 0, 2 * Math.PI); ctx.fill();
  ctx.fillStyle = '#7f8a96';
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillText(title, 6, 6);
  // From here on (0, 0) is the middle of the dial, which keeps the maths below short.
  ctx.translate(CX, CY);
}

// Text centered at (x, y) relative to the middle of the dial.
function text(ctx, s, x, y, size, color = '#fff') {
  ctx.fillStyle = color;
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y);
}

// A tick mark on the rim at `angle` (radians, 0 = pointing right, growing clockwise like canvas angles).
function tick(ctx, angle, length, width = 2, color = '#fff') {
  ctx.strokeStyle = color; ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(Math.cos(angle) * R * 0.97, Math.sin(angle) * R * 0.97);
  ctx.lineTo(Math.cos(angle) * (R * 0.97 - length), Math.sin(angle) * (R * 0.97 - length));
  ctx.stroke();
}

// A needle from the middle pointing at `angle`.
function needle(ctx, angle, length, width = 6, color = '#fff') {
  ctx.save();
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-length * 0.15, -width / 2);
  ctx.lineTo(length * 0.9, -width / 3);
  ctx.lineTo(length, 0);
  ctx.lineTo(length * 0.9, width / 3);
  ctx.lineTo(-length * 0.15, width / 2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#444';
  ctx.beginPath(); ctx.arc(0, 0, 7, 0, 2 * Math.PI); ctx.fill();
}

// A colored band along the rim, between two angles.
function band(ctx, from, to, color) {
  ctx.strokeStyle = color; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.arc(0, 0, R * 0.86, from, to); ctx.stroke();
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---------------------------------------------------------------- 1. airspeed indicator (knots)
export function drawAirspeed(ctx, flight) {
  startGauge(ctx, 'AIRSPEED');
  // 0 knots at the top, 160 knots almost a full turn later (real dials leave a gap near zero)
  const angleFor = (kt) => -Math.PI / 2 + (clamp(kt, 0, 170) / 170) * 2 * Math.PI * 0.92;
  band(ctx, angleFor(48), angleFor(129), '#2fb24a');   // green: normal operating range
  band(ctx, angleFor(129), angleFor(163), '#e8c33a');  // yellow: caution, smooth air only
  tick(ctx, angleFor(163), 26, 4, '#e03030');          // red line: never exceed
  for (let kt = 0; kt <= 160; kt += 10) {
    tick(ctx, angleFor(kt), kt % 20 ? 8 : 16);
    if (kt % 40 === 0 && kt > 0) text(ctx, String(kt), Math.cos(angleFor(kt)) * R * 0.66, Math.sin(angleFor(kt)) * R * 0.66, 18);
  }
  text(ctx, 'KNOTS', 0, 34, 12, '#aaa');
  needle(ctx, angleFor(flight.airspeed), R * 0.88);
}

// ---------------------------------------------------------------- 2. attitude indicator (artificial horizon)
export function drawAttitude(ctx, flight) {
  startGauge(ctx, 'ATTITUDE');
  const pxPerDegree = 3;     // how far the horizon moves for each degree of pitch
  ctx.save();
  ctx.beginPath(); ctx.arc(0, 0, R * 0.96, 0, 2 * Math.PI); ctx.clip();   // keep the sky and ground inside the dial
  ctx.rotate(-flight.roll * DEG);                                          // bank right: the horizon tilts left
  const horizonY = clamp(flight.pitch, -35, 35) * pxPerDegree;             // nose up: the horizon drops
  ctx.fillStyle = '#2f78c4'; ctx.fillRect(-2 * R, horizonY - 3 * R, 4 * R, 3 * R);   // sky
  ctx.fillStyle = '#8a5a2b'; ctx.fillRect(-2 * R, horizonY, 4 * R, 3 * R);           // ground
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  for (let p = -30; p <= 30; p += 10) {                                    // pitch ladder every 10 degrees
    const y = horizonY - p * pxPerDegree, half = p === 0 ? 2 * R : 24;
    ctx.beginPath(); ctx.moveTo(-half, y); ctx.lineTo(half, y); ctx.stroke();
    if (p !== 0) text(ctx, String(Math.abs(p)), half + 14, y, 12);
  }
  ctx.restore();
  // the little orange airplane never moves: it is "you"
  ctx.strokeStyle = '#f5b324'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-60, 0); ctx.lineTo(-20, 0); ctx.lineTo(-10, 9); ctx.moveTo(60, 0); ctx.lineTo(20, 0); ctx.lineTo(10, 9); ctx.stroke();
  ctx.lineCap = 'butt';
  ctx.fillStyle = '#f5b324'; ctx.beginPath(); ctx.arc(0, 0, 4, 0, 2 * Math.PI); ctx.fill();
  // bank pointer at the top
  ctx.beginPath(); ctx.moveTo(0, -R * 0.8); ctx.lineTo(-7, -R * 0.68); ctx.lineTo(7, -R * 0.68); ctx.closePath(); ctx.fill();
}

// ---------------------------------------------------------------- 3. altimeter (feet)
export function drawAltimeter(ctx, flight) {
  startGauge(ctx, 'ALTIMETER');
  // A wrong altimeter setting makes the reading wrong, just like in a real airplane:
  // every 0.01 inHg above standard (29.92) adds about 10 feet.
  const shown = flight.altitude + (flight.baro - 29.92) * 1000;
  for (let i = 0; i < 50; i++) tick(ctx, -Math.PI / 2 + (i / 50) * 2 * Math.PI, i % 5 ? 7 : 16, i % 5 ? 1 : 3);
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * 2 * Math.PI;
    text(ctx, String(i), Math.cos(a) * R * 0.68, Math.sin(a) * R * 0.68, 20);
  }
  // digital readout and the altimeter setting window ("Kollsman window")
  ctx.fillStyle = '#000'; ctx.fillRect(-44, 18, 88, 24); ctx.fillRect(-30, 52, 60, 20);
  text(ctx, Math.round(shown).toLocaleString('en-US'), 0, 30, 17);
  text(ctx, flight.baro.toFixed(2), 0, 62, 13, '#9fd2ff');
  const ft = Math.max(0, shown);
  needle(ctx, -Math.PI / 2 + ((ft % 10000) / 10000) * 2 * Math.PI, R * 0.5, 10);  // short hand: thousands
  needle(ctx, -Math.PI / 2 + ((ft % 1000) / 1000) * 2 * Math.PI, R * 0.85, 6);    // long hand: hundreds
}

// ---------------------------------------------------------------- 4. turn coordinator
export function drawTurnCoordinator(ctx, flight) {
  startGauge(ctx, 'TURN COORDINATOR');
  // A "standard rate" turn is 3 degrees per second (a full circle in 2 minutes); the wing tips the mark at 20 degrees.
  const tilt = clamp(flight.turnRate / 3, -1.5, 1.5) * 20 * DEG;
  for (const a of [0, 20 * DEG]) { tick(ctx, Math.PI - a, 16, 3); tick(ctx, a, 16, 3); }
  text(ctx, 'L', -R * 0.72, 40, 16); text(ctx, 'R', R * 0.72, 40, 16);
  text(ctx, '2 MIN', 0, -R * 0.55, 11, '#aaa');
  ctx.save(); ctx.rotate(tilt);                                   // the little airplane seen from behind
  ctx.fillStyle = '#eee';
  ctx.fillRect(-R * 0.68, -3, R * 1.36, 6);
  ctx.beginPath(); ctx.arc(0, 0, 10, 0, 2 * Math.PI); ctx.fill();
  ctx.fillRect(-2, -24, 4, 16);
  ctx.restore();
  // the ball: centered when the turn is coordinated ("step on the ball" with the rudder)
  ctx.fillStyle = '#2b2b22'; ctx.fillRect(-46, 26, 92, 18);
  ctx.strokeStyle = '#ddd'; ctx.lineWidth = 1; ctx.strokeRect(-11, 26, 22, 18);
  ctx.fillStyle = '#111'; ctx.strokeStyle = '#999';
  ctx.beginPath(); ctx.arc(clamp(flight.slip, -1, 1) * 36, 35, 8, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
}

// ---------------------------------------------------------------- 5. heading indicator, with heading bug
export function drawHeading(ctx, flight) {
  startGauge(ctx, 'HEADING');
  ctx.save();
  ctx.rotate(-flight.heading * DEG);                 // the card turns, the airplane in the middle stays put
  for (let d = 0; d < 360; d += 5) {
    tick(ctx, d * DEG - Math.PI / 2, d % 30 ? (d % 10 ? 6 : 10) : 16, d % 10 ? 1 : 2);
    if (d % 30 === 0) {
      ctx.save(); ctx.rotate(d * DEG);
      const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[d] || String(d / 10);
      text(ctx, label, 0, -R * 0.66, d % 90 ? 16 : 20, d % 90 ? '#fff' : '#ffd166');
      ctx.restore();
    }
  }
  // the orange heading bug turns with the card; the left knob moves it
  ctx.rotate(flight.headingBug * DEG);
  ctx.fillStyle = '#ff8c1a';
  ctx.fillRect(-9, -R * 0.99, 18, 10);
  ctx.restore();
  ctx.strokeStyle = '#f5b324'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -34); ctx.lineTo(0, 32); ctx.moveTo(-32, -4); ctx.lineTo(32, -4); ctx.moveTo(-12, 26); ctx.lineTo(12, 26); ctx.stroke();
  ctx.lineCap = 'butt';
  const pad = (d) => String(((Math.round(d) % 360) + 360) % 360).padStart(3, '0');
  ctx.fillStyle = '#000'; ctx.fillRect(-36, 44, 72, 20);
  text(ctx, `${pad(flight.heading)}°`, 0, 54, 14, '#cfe');
  // the bug's number goes in the top-right corner of the screen, outside the dial
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#ff8c1a'; ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'top';
  ctx.fillText(`BUG ${pad(flight.headingBug)}`, WIDTH - 6, 6);
}

// ---------------------------------------------------------------- 6. vertical speed indicator (feet per minute)
export function drawVerticalSpeed(ctx, flight) {
  startGauge(ctx, 'VERTICAL SPEED');
  // zero points left (9 o'clock); climbing swings the needle up, descending swings it down
  const angleFor = (fpm) => Math.PI + (clamp(fpm, -2000, 2000) / 2000) * Math.PI * 0.95;
  for (let v = -2000; v <= 2000; v += 100) {
    tick(ctx, angleFor(v), v % 500 ? 7 : 15, v % 500 ? 1 : 2);
    if (v % 1000 === 0) text(ctx, String(Math.abs(v / 1000)), Math.cos(angleFor(v)) * R * 0.66, Math.sin(angleFor(v)) * R * 0.66, 18);
  }
  text(ctx, 'UP', -28, -30, 12, '#aaa'); text(ctx, 'DOWN', -28, 30, 12, '#aaa');
  text(ctx, '×1000 FT/MIN', 28, 0, 10, '#aaa');
  needle(ctx, angleFor(flight.verticalSpeed), R * 0.88);
}

// The list the page uses for the dashboard and the gauge picker, in panel button order (S1 to S6).
export const GAUGES = [
  { name: 'Airspeed', draw: drawAirspeed },
  { name: 'Attitude', draw: drawAttitude },
  { name: 'Altimeter', draw: drawAltimeter },
  { name: 'Turn coordinator', draw: drawTurnCoordinator },
  { name: 'Heading', draw: drawHeading },
  { name: 'Vertical speed', draw: drawVerticalSpeed },
];
