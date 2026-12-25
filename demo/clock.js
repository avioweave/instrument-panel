// clock.js - a screen that is NOT a gauge, to show the panel is just a 320x240 colour display:
// you can draw anything on it. This one shows the time and a friendly hello.

export function drawClock(ctx, flight) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // a sky-to-night gradient background, just because we can
  const sky = ctx.createLinearGradient(0, 0, 0, 240);
  sky.addColorStop(0, '#16324f');
  sky.addColorStop(1, '#05080c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 320, 240);

  const now = new Date();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '700 64px system-ui, sans-serif';
  ctx.fillText(now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }), 160, 95);
  ctx.font = '500 16px system-ui, sans-serif';
  ctx.fillStyle = '#9fd2ff';
  ctx.fillText(now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }), 160, 145);
  ctx.fillStyle = '#ffd166';
  ctx.fillText('Hello from your web page!', 160, 190);
  // a seconds dot that runs around the edge, so you can see the picture updating
  const a = (now.getSeconds() / 60) * 2 * Math.PI - Math.PI / 2;
  ctx.beginPath(); ctx.arc(160 + Math.cos(a) * 150, 120 + Math.sin(a) * 110, 5, 0, 2 * Math.PI); ctx.fill();
}
