/**
 * Christophe's car: a BLACK compact hybrid SUV (Austral E-Tech full hybrid, "esprit Alpine" trim):
 * black body + gloss-black roof, satin/blue accents, C-shaped LED daytime lights, thin full-width
 * rear light bar, roof rails, dark 20" wheels, small stylised "A" badge on the front wing.
 * Shared drawing helpers, canvas 2D, logical px. Flat neo-retro style, no shadowBlur in the road view.
 * (Function names kept from v1 for compatibility: drawAlpineSide / drawAlpineTop.)
 */

export const ALPINE_COLORS = {
  body: '#15171C',
  bodyLight: '#262A32',
  bodyHighlight: '#4A505C',
  roof: '#08090B',
  cladding: '#23262D',
  glass: '#1E3A5F',
  glassDark: '#142A45',
  glassShine: 'rgba(180, 215, 255, 0.35)',
  rail: '#7A828E',
  accent: '#0051FF',      // "esprit Alpine" blue
  accentSatin: '#3D7BFF',
  accentGlow: 'rgba(0, 81, 255, 0.55)',
  tyre: '#0A0A0C',
  rim: '#2B2F36',
  rimSpoke: '#5A616D',
  drl: '#F4F8FF',
  light: '#FFF6D5',
  rear: '#FF3B30',
};

/** Small stylised "A" (triangle + crossbar), centred on (x, y). */
function badgeA(g, x, y, h, color) {
  g.strokeStyle = color;
  g.lineWidth = Math.max(1.2, h * 0.22);
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(x - h * 0.45, y + h / 2); g.lineTo(x, y - h / 2); g.lineTo(x + h * 0.45, y + h / 2);
  g.moveTo(x - h * 0.22, y + h * 0.12); g.lineTo(x + h * 0.22, y + h * 0.12);
  g.stroke();
}

/**
 * Side view (title screen / transitions / tri). Car faces LEFT (nose at negative x).
 * (x, y) = centre of the car at ground contact; ≈ 312 × 128 px at s = 1.
 */
export function drawAlpineSide(g, x, y, s = 1, { wheelAngle = 0, glow = true } = {}) {
  const C = ALPINE_COLORS;
  g.save();
  g.translate(x, y);
  g.scale(s, s);

  // ground shadow
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.beginPath();
  g.ellipse(0, 2, 156, 10, 0, 0, Math.PI * 2);
  g.fill();

  // body: compact SUV, tall-ish, coupé-like sloping roofline
  g.fillStyle = C.body;
  g.beginPath();
  g.moveTo(-150, -20);
  g.lineTo(-156, -44);                                  // bumper face
  g.quadraticCurveTo(-155, -64, -134, -68);             // nose
  g.lineTo(-76, -80);                                   // bonnet
  g.quadraticCurveTo(-50, -110, -22, -118);             // windscreen
  g.quadraticCurveTo(40, -123, 92, -113);               // roof, sloping back
  g.quadraticCurveTo(126, -104, 144, -88);              // tail slope
  g.lineTo(154, -80);                                   // spoiler lip
  g.quadraticCurveTo(157, -58, 153, -38);               // tailgate
  g.lineTo(150, -20);
  g.closePath();
  g.fill();

  // side glass (DLO): beltline rises toward the rear
  g.fillStyle = C.glass;
  g.beginPath();
  g.moveTo(-66, -82);
  g.quadraticCurveTo(-46, -106, -20, -112);
  g.quadraticCurveTo(38, -117, 86, -108);
  g.quadraticCurveTo(110, -102, 126, -90);
  g.lineTo(-66, -82);
  g.closePath();
  g.fill();
  g.fillStyle = C.glassShine;
  g.beginPath();
  g.moveTo(-52, -86); g.quadraticCurveTo(-36, -104, -14, -108); g.lineTo(-26, -86); g.closePath();
  g.fill();
  // black pillars (floating-roof look)
  g.fillStyle = C.roof;
  g.beginPath(); g.moveTo(14, -116); g.lineTo(22, -116); g.lineTo(24, -84); g.lineTo(16, -84); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(88, -110); g.lineTo(100, -107); g.lineTo(118, -88); g.lineTo(104, -87); g.closePath(); g.fill();

  // gloss-black roof + roof rails
  g.strokeStyle = C.roof;
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(-24, -117); g.quadraticCurveTo(40, -122, 92, -112);
  g.stroke();
  g.strokeStyle = C.rail;
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(-12, -125); g.quadraticCurveTo(40, -129, 96, -119);
  g.moveTo(-8, -125); g.lineTo(-8, -120); g.moveTo(90, -120); g.lineTo(90, -115);
  g.stroke();

  // shoulder highlight
  g.strokeStyle = C.bodyHighlight;
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(-132, -66); g.lineTo(-76, -78);
  g.moveTo(-60, -78); g.lineTo(146, -84);
  g.stroke();

  // door lines + handles
  g.strokeStyle = '#000';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(-62, -80); g.lineTo(-58, -30);
  g.moveTo(20, -84); g.lineTo(24, -30);
  g.stroke();
  g.fillStyle = C.bodyHighlight;
  g.fillRect(-36, -70, 14, 3); g.fillRect(44, -72, 14, 3);

  // mirror (satin blue cap edge)
  g.fillStyle = C.body;
  g.beginPath(); g.moveTo(-64, -84); g.lineTo(-50, -92); g.lineTo(-44, -84); g.closePath(); g.fill();
  g.fillStyle = C.accentSatin;
  g.fillRect(-58, -90, 10, 2);

  // lower satin cladding band + blue accent line
  g.fillStyle = C.cladding;
  g.fillRect(-150, -32, 302, 12);
  if (glow) { g.shadowColor = C.accentGlow; g.shadowBlur = 10; }
  g.strokeStyle = C.accent;
  g.lineWidth = 2.5;
  g.beginPath(); g.moveTo(-138, -33); g.lineTo(146, -33); g.stroke();
  g.shadowBlur = 0;

  // front: C-shaped LED daytime running light + lower grille
  g.fillStyle = '#0B0C10';
  g.fillRect(-156, -44, 10, 14);
  if (glow) { g.shadowColor = 'rgba(220,235,255,0.9)'; g.shadowBlur = 8; }
  g.strokeStyle = C.drl;
  g.lineWidth = 3;
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(-132, -66); g.lineTo(-148, -63); g.lineTo(-154, -54); g.lineTo(-150, -42);
  g.stroke();
  g.shadowBlur = 0;
  g.fillStyle = C.light;
  g.beginPath(); g.ellipse(-142, -58, 5, 3, -0.2, 0, Math.PI * 2); g.fill();

  // rear: thin full-width light bar (wraps round the corner)
  if (glow) { g.shadowColor = 'rgba(255,59,48,0.8)'; g.shadowBlur = 8; }
  g.fillStyle = C.rear;
  g.fillRect(128, -82, 26, 3.5);
  g.shadowBlur = 0;

  // "A" badge on the front wing
  badgeA(g, -104, -56, 11, C.accentSatin);

  // wheels: arches, tyres, dark 20" rims
  for (const wx of [-98, 98]) {
    g.fillStyle = C.cladding;
    g.beginPath(); g.arc(wx, -26, 36, Math.PI, 0); g.fill();
    g.fillStyle = '#050507';
    g.beginPath(); g.arc(wx, -26, 32, Math.PI, 0); g.fill();
    g.fillStyle = C.tyre;
    g.beginPath(); g.arc(wx, -28, 28, 0, Math.PI * 2); g.fill();
    g.fillStyle = C.rim;
    g.beginPath(); g.arc(wx, -28, 20, 0, Math.PI * 2); g.fill();
    g.strokeStyle = C.rimSpoke;
    g.lineWidth = 2.5;
    g.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = wheelAngle + (i * Math.PI * 2) / 5;
      for (const d of [-0.12, 0.12]) {
        g.moveTo(wx + Math.cos(a + d) * 5, -28 + Math.sin(a + d) * 5);
        g.lineTo(wx + Math.cos(a + d * 0.5) * 19, -28 + Math.sin(a + d * 0.5) * 19);
      }
    }
    g.stroke();
    g.strokeStyle = '#3A3F48';
    g.lineWidth = 1.5;
    g.beginPath(); g.arc(wx, -28, 20, 0, Math.PI * 2); g.stroke();
    g.fillStyle = C.accent;
    g.beginPath(); g.arc(wx, -28, 3.5, 0, Math.PI * 2); g.fill();
  }

  g.restore();
}

/** Body outline of the top-down SUV (faces up, centre origin, 66 × 124 at s = 1). */
function suvTopPath(g) {
  g.beginPath();
  g.moveTo(0, -62);
  g.bezierCurveTo(18, -62, 30, -59, 31, -48);   // nose corner
  g.bezierCurveTo(33, -30, 32, -10, 32, 10);    // flank
  g.bezierCurveTo(32, 30, 33, 46, 31, 54);      // rear hip
  g.bezierCurveTo(29, 61, 16, 62, 0, 62);       // tail
  g.bezierCurveTo(-16, 62, -29, 61, -31, 54);
  g.bezierCurveTo(-33, 46, -32, 30, -32, 10);
  g.bezierCurveTo(-32, -10, -33, -30, -31, -48);
  g.bezierCurveTo(-30, -59, -18, -62, 0, -62);
  g.closePath();
}

/** Thin satin-blue accent line along both flanks. */
function suvTopAccent(g) {
  g.beginPath();
  g.moveTo(-30, -36); g.quadraticCurveTo(-29, 6, -30, 44);
  g.moveTo(30, -36); g.quadraticCurveTo(29, 6, 30, 44);
  g.stroke();
}

/**
 * Top-down view (road scroller). Car faces UP. (x, y) = centre; ≈ 66 × 124 px at s = 1.
 * opts: tilt (radians, lane-change lean), sport (E-Tech boost: blue glow), damage (0..1 scratches/cracks).
 * No shadowBlur: glows are layered translucent shapes (cheap on mobile).
 */
export function drawAlpineTop(g, x, y, s = 1, { tilt = 0, sport = false, damage = 0 } = {}) {
  const C = ALPINE_COLORS;
  const pulse = sport ? 0.75 + 0.25 * Math.sin(performance.now() / 90) : 0;
  g.save();
  g.translate(x, y);
  g.rotate(tilt);
  g.scale(s, s);

  // E-Tech boost underglow
  if (sport) {
    g.fillStyle = C.accentGlow;
    g.globalAlpha = 0.45 * pulse;
    g.beginPath(); g.ellipse(0, 4, 54, 86, 0, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 0.6 * pulse;
    g.beginPath(); g.ellipse(0, 4, 42, 73, 0, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1;
  }

  // ground shadow
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.beginPath(); g.ellipse(4, 8, 36, 65, 0, 0, Math.PI * 2); g.fill();

  // tyres (wide 20")
  g.fillStyle = C.tyre;
  g.fillRect(-36, -48, 9, 25); g.fillRect(27, -48, 9, 25);
  g.fillRect(-36, 26, 9, 26); g.fillRect(27, 26, 9, 26);

  // body
  g.fillStyle = C.body;
  suvTopPath(g);
  g.fill();
  g.strokeStyle = '#000';
  g.lineWidth = 1.5;
  g.stroke();

  // bonnet creases
  g.strokeStyle = C.bodyHighlight;
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(-12, -57); g.quadraticCurveTo(-15, -44, -15, -30);
  g.moveTo(12, -57); g.quadraticCurveTo(15, -44, 15, -30);
  g.stroke();

  // C-shaped LED daytime running lights (front corners)
  g.strokeStyle = C.drl;
  g.lineWidth = 2.5;
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(-12, -60); g.lineTo(-24, -58); g.lineTo(-29, -50);
  g.moveTo(12, -60); g.lineTo(24, -58); g.lineTo(29, -50);
  g.stroke();
  // "A" badge on the nose
  badgeA(g, 0, -55, 6, C.accentSatin);

  // side mirrors (satin blue caps)
  g.fillStyle = C.body;
  g.beginPath(); g.ellipse(-35, -20, 6, 3.5, -0.3, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(35, -20, 6, 3.5, 0.3, 0, Math.PI * 2); g.fill();
  g.fillStyle = C.accentSatin;
  g.fillRect(-40, -21, 4, 2); g.fillRect(36, -21, 4, 2);

  // windscreen
  g.fillStyle = C.glass;
  g.beginPath();
  g.moveTo(-23, -30); g.quadraticCurveTo(0, -35, 23, -30);
  g.lineTo(21, -12); g.lineTo(-21, -12); g.closePath();
  g.fill();
  g.fillStyle = C.glassShine;
  g.beginPath(); g.moveTo(-18, -29); g.lineTo(-6, -31); g.lineTo(-12, -14); g.lineTo(-18, -14); g.closePath(); g.fill();

  // gloss-black roof with panoramic glass
  g.fillStyle = C.roof;
  g.beginPath();
  g.moveTo(-22, -12); g.lineTo(22, -12);
  g.quadraticCurveTo(24, 12, 21, 36); g.lineTo(-21, 36);
  g.quadraticCurveTo(-24, 12, -22, -12); g.closePath();
  g.fill();
  g.fillStyle = C.glassDark;
  g.beginPath();
  g.moveTo(-15, -7); g.lineTo(15, -7); g.lineTo(14, 28); g.lineTo(-14, 28); g.closePath();
  g.fill();
  g.fillStyle = 'rgba(180, 215, 255, 0.22)';
  g.beginPath(); g.moveTo(-14, -6); g.lineTo(-4, -6); g.lineTo(-13, 12); g.closePath(); g.fill();
  g.strokeStyle = '#000';
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(-15, 10); g.lineTo(15, 10); g.stroke();
  // roof rails
  g.strokeStyle = C.rail;
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(-20, -8); g.lineTo(-20, 32);
  g.moveTo(20, -8); g.lineTo(20, 32);
  g.stroke();

  // rear window + tailgate
  g.fillStyle = C.glass;
  g.beginPath(); g.moveTo(-19, 36); g.lineTo(19, 36); g.lineTo(16, 47); g.lineTo(-16, 47); g.closePath(); g.fill();
  g.strokeStyle = C.bodyHighlight;
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(-20, 52); g.lineTo(20, 52); g.stroke();

  // thin full-width rear light bar
  g.fillStyle = C.rear;
  g.fillRect(-27, 57, 54, 2.5);
  g.fillRect(-30, 53, 5, 6); g.fillRect(25, 53, 5, 6);

  // satin-blue accent (glowing in E-Tech boost)
  if (sport) {
    g.strokeStyle = C.accentGlow;
    g.lineWidth = 7;
    g.globalAlpha = pulse;
    suvTopAccent(g);
    g.globalAlpha = 1;
  }
  g.strokeStyle = C.accent;
  g.lineWidth = 2;
  suvTopAccent(g);

  // damage: scratches, then cracked windscreen + dent
  if (damage > 0.01) {
    g.strokeStyle = 'rgba(205,210,220,0.85)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(-27, -16); g.lineTo(-18, -2);
    g.moveTo(-25, -6); g.lineTo(-19, -18);
    g.moveTo(22, 30); g.lineTo(28, 44);
    g.stroke();
    if (damage > 0.5) {
      g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(8, -22); g.lineTo(14, -14); g.moveTo(8, -22); g.lineTo(0, -16);
      g.moveTo(8, -22); g.lineTo(12, -29); g.moveTo(8, -22); g.lineTo(2, -27);
      g.stroke();
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.beginPath(); g.ellipse(-24, 34, 6, 9, 0.2, 0, Math.PI * 2); g.fill();
    }
  }

  g.restore();
}
