/**
 * Flat neo-retro location backdrops, drawn on canvas behind dialogues/screens.
 * drawBackdrop(g, app, locationId, t)
 */
import { drawAlpineSide } from '../components/alpineCar.js';

function sky(g, W, H, [top, bottom]) {
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, top);
  grd.addColorStop(1, bottom);
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
}

function house(g, x, y, w, h, wall, roof, lit = false) {
  g.fillStyle = wall;
  g.fillRect(x, y - h, w, h);
  g.fillStyle = roof;
  g.beginPath();
  g.moveTo(x - 8, y - h);
  g.lineTo(x + w / 2, y - h - w * 0.45);
  g.lineTo(x + w + 8, y - h);
  g.closePath();
  g.fill();
  g.fillStyle = lit ? '#FFD86B' : '#5B7DB1';
  g.fillRect(x + w * 0.18, y - h * 0.7, w * 0.22, h * 0.28);
  g.fillRect(x + w * 0.6, y - h * 0.7, w * 0.22, h * 0.28);
  g.fillStyle = '#6B4423';
  g.fillRect(x + w * 0.4, y - h * 0.38, w * 0.2, h * 0.38);
}

function tree(g, x, y, r, c = '#2E7D32') {
  g.fillStyle = '#5D4037';
  g.fillRect(x - 4, y - r * 0.8, 8, r * 0.8);
  g.fillStyle = c;
  g.beginPath(); g.arc(x, y - r * 1.2, r, 0, Math.PI * 2); g.fill();
}

function pine(g, x, y, h, c = '#1B5E20', snow = false) {
  g.fillStyle = '#4E342E';
  g.fillRect(x - 3, y - h * 0.2, 6, h * 0.2);
  for (let i = 0; i < 3; i++) {
    const yy = y - h * 0.15 - i * h * 0.25;
    const ww = h * (0.42 - i * 0.1);
    g.fillStyle = c;
    g.beginPath(); g.moveTo(x - ww, yy); g.lineTo(x, yy - h * 0.38); g.lineTo(x + ww, yy); g.closePath(); g.fill();
    if (snow) {
      g.fillStyle = '#F4F8FB';
      g.beginPath(); g.moveTo(x - ww * 0.45, yy - h * 0.2); g.lineTo(x, yy - h * 0.38); g.lineTo(x + ww * 0.45, yy - h * 0.2); g.closePath(); g.fill();
    }
  }
}

export function drawBackdrop(g, app, locId, t = 0, { sign = true } = {}) {
  const { W, H } = app;
  const loc = app.content.locations[locId] ?? app.content.locations.maurepas;
  sky(g, W, H, loc.sky);
  const horizon = H * 0.5;

  // sun / moon
  g.fillStyle = locId === 'sainthilaire' ? '#F4F8FB' : '#FFE08A';
  g.beginPath(); g.arc(W * 0.78, H * 0.14, 38, 0, Math.PI * 2); g.fill();

  // drifting clouds
  g.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < 3; i++) {
    const cx = ((t * 12 + i * 220) % (W + 200)) - 100;
    const cy = H * (0.1 + i * 0.07);
    g.beginPath();
    g.arc(cx, cy, 22, 0, Math.PI * 2);
    g.arc(cx + 26, cy - 8, 26, 0, Math.PI * 2);
    g.arc(cx + 54, cy, 20, 0, Math.PI * 2);
    g.fill();
  }

  // ground
  g.fillStyle = loc.ground;
  g.fillRect(0, horizon, W, H - horizon);

  if (locId === 'jard') {
    // sea + dunes
    g.fillStyle = '#3A7CA5';
    g.fillRect(0, horizon - 40, W, 50);
    g.fillStyle = 'rgba(255,255,255,0.5)';
    for (let i = 0; i < 6; i++) g.fillRect(((t * 30 + i * 110) % (W + 60)) - 60, horizon - 22 + (i % 2) * 14, 40, 3);
    g.fillStyle = '#E8D9A8';
    g.beginPath(); g.ellipse(W * 0.3, horizon + 10, 260, 40, 0, Math.PI, 0); g.fill();
    for (let i = 0; i < 4; i++) pine(g, 60 + i * 140, horizon + 20, 110, '#2E5E3A');
    house(g, W * 0.55, horizon + 40, 140, 120, '#F7F1E3', '#C0392B');
  } else if (locId === 'sainthilaire') {
    // snowy night, lit holiday house
    g.fillStyle = '#E3ECF5';
    g.beginPath(); g.ellipse(W / 2, horizon + 10, W * 0.8, 60, 0, Math.PI, 0); g.fill();
    for (let i = 0; i < 5; i++) pine(g, 40 + i * 120, horizon + 30, 120, '#1B4332', true);
    house(g, W * 0.3, horizon + 60, 220, 150, '#F7F1E3', '#34495E', true);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 40; i++) {
      const fx = (i * 97 + Math.sin(t + i) * 20) % W;
      const fy = (i * 53 + t * 40) % H;
      g.beginPath(); g.arc(fx, fy, 2 + (i % 3), 0, Math.PI * 2); g.fill();
    }
  } else if (locId === 'mallievre') {
    // river valley village + festival flags
    g.fillStyle = '#4FA3D1';
    g.fillRect(0, horizon + 90, W, 34);
    g.fillStyle = '#4A7A2F';
    g.beginPath(); g.ellipse(W * 0.2, horizon + 10, 220, 90, 0, Math.PI, 0); g.fill();
    house(g, 40, horizon + 60, 110, 90, '#E9DCC4', '#8D6E63');
    house(g, 190, horizon + 70, 120, 100, '#E9DCC4', '#795548');
    house(g, 350, horizon + 60, 120, 90, '#F2E6CF', '#8D6E63');
    const cols = ['#F4D03F', '#E74C3C', '#217346', '#0051FF'];
    g.strokeStyle = '#333'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, horizon - 70); g.quadraticCurveTo(W / 2, horizon - 30, W, horizon - 70); g.stroke();
    for (let i = 0; i < 14; i++) {
      const fx = (i + 0.5) * (W / 14);
      const fy = horizon - 70 + Math.sin((fx / W) * Math.PI) * 30;
      g.fillStyle = cols[i % 4];
      g.beginPath(); g.moveTo(fx - 10, fy); g.lineTo(fx + 10, fy); g.lineTo(fx, fy + 22); g.closePath(); g.fill();
    }
  } else {
    // maurepas / cholet: suburban houses + hedges
    for (let i = 0; i < 4; i++) tree(g, 30 + i * 150, horizon + 20, 34, i % 2 ? '#388E3C' : '#2E7D32');
    house(g, 60, horizon + 80, 170, 120, '#F5EBDD', '#B5523B');
    house(g, 300, horizon + 70, 150, 110, '#EFE4D2', '#9C4A35');
    g.fillStyle = '#9E9E9E';
    g.fillRect(0, horizon + 120, W, 70);
    drawAlpineSide(g, W * 0.6, horizon + 175, 0.7, { glow: true });
  }

  // location sign
  if (!sign) return;
  g.save();
  g.translate(W / 2, H * 0.08 + 30);
  g.fillStyle = '#fff';
  g.strokeStyle = '#C0392B';
  g.lineWidth = 6;
  roundRect(g, -150, -34, 300, 68, 10);
  g.fill(); g.stroke();
  g.fillStyle = '#0B1020';
  g.font = 'bold 30px "Arial Black", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(`${loc.name} (${loc.dept})`, 0, 2, 280);
  g.restore();
}

export function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
