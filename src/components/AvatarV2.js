/**
 * Detailed avatar renderer (avatars with `v: 2`, made with tools/avatar-editor).
 * Pure string output, no DOM: the editor page embeds this very file, so both always match.
 * Every field is optional: missing or unknown values fall back to DEFAULT_V2.
 */
export const DEFAULT_V2 = {
  v: 2,
  skin: '#F2C9AC', faceShape: 'oval', faceWidth: 0, jaw: 0, chin: 0, chinDetail: 'none',
  cheeks: 'soft', freckles: 'none', mole: 'none', dimples: false, wrinkles: 0, eyeBags: 0,
  earSize: 0, earsOut: false,
  eyeShape: 'dot', eyeSize: 0, eyeSpacing: 0, eyeHeight: 0, eyeColor: '#111111', lashes: 0, eyeshadow: 'none',
  browShape: 'soft', browThickness: 0, browHeight: 0, browColor: 'auto',
  noseShape: 'soft', noseSize: 0,
  mouthShape: 'soft', mouthWidth: 0, mouthHeight: 0, lips: 'none',
  hairTop: 'short', hairLength: 'none', fringe: 'none', hairFlip: false, hairVolume: 0, earsVisible: true,
  hairColor: '#4A2E1F', hairEffect: 'none', hairColor2: '#D9DCE0',
  beard: 'none', beardColor: 'auto',
  glasses: 'none', glassesColor: '#2B2B2B', glassesThickness: 0, glassesSize: 0, glassesLow: 0, lens: 'clear',
  top: 'tee', topColor: '#2980B9', topColor2: '#FFFFFF', pattern: 'none', build: 0,
  headwear: 'none', headwearColor: '#C0392B', earrings: 'none', earringColor: '#E8B923',
  neckwear: 'none', neckwearColor: '#E74C3C', prop: 'none',
  badgeColor: '#2980B9',
};

const HEX = /^#[0-9a-f]{6}$/i;
const COLOR_KEYS = ['skin', 'eyeColor', 'hairColor', 'hairColor2', 'glassesColor', 'topColor', 'topColor2',
  'headwearColor', 'earringColor', 'neckwearColor', 'badgeColor'];

function mix(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) + amt * 255)));
  return '#' + [ch(16), ch(8), ch(0)].map((v) => v.toString(16).padStart(2, '0')).join('');
}
const p = (d, fill, extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`;
const line = (d, c, w = 1.5, extra = '') =>
  `<path d="${d}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
const dot = (x, y, r, fill, extra = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${extra}/>`;
const dots = (list, r, fill) => list.map(([x, y, rr]) => dot(x, y, rr ?? r, fill)).join('');
const flipX = (s) => `<g transform="translate(100 0) scale(-1 1)">${s}</g>`;
const both = (s) => s + flipX(s);

// ---------------------------------------------------------------- head
// W: half width at the temples, J: at the jaw, C: chin, cy: bottom of the chin
const FACES = {
  oval: [20, 17.6, 8, 72], round: [21.6, 21, 11, 70.5], square: [20.2, 20.4, 14, 73],
  narrow: [18.2, 15.6, 6.5, 73], long: [18.6, 17.2, 9, 77], heart: [21, 15.6, 4, 73],
  diamond: [20.4, 16.4, 3.5, 75], pear: [19, 21.4, 13, 73],
};
function headGeometry(a) {
  const [W, J, C, cy] = FACES[a.faceShape] ?? FACES.oval;
  return { W: W + a.faceWidth * 0.8, J: J + a.faceWidth * 0.8 + a.jaw * 0.9, C: Math.max(2, C + a.jaw * 1.2), cy: cy + a.chin };
}
function facePath({ W, J, C, cy }) {
  const l = 50 - W; const r = 50 + W; const jl = 50 - J; const jr = 50 + J;
  return `M${l} 45 C${l} 31 ${50 - W * 0.62} 24 50 24 C${50 + W * 0.62} 24 ${r} 31 ${r} 45 `
    + `C${r} 51 ${jr + 0.4} 55 ${jr} 59 C${jr - 0.6} ${cy - 6} ${50 + C + 3} ${cy} ${50 + C * 0.45} ${cy} `
    + `L${50 - C * 0.45} ${cy} C${50 - C - 3} ${cy} ${jl + 0.6} ${cy - 6} ${jl} 59 C${jl - 0.4} 55 ${l} 51 ${l} 45 Z`;
}

function skinDetails(a, h) {
  const d = mix(a.skin, -0.22);
  let o = '';
  const blush = { soft: ['#E8826F', 0.3, 4, 2.5], rosy: ['#E8604F', 0.42, 5, 3.4], round: ['#E8604F', 0.32, 6, 5] }[a.cheeks];
  if (blush) {
    const [c, op, rx, ry] = blush;
    o += both(`<ellipse cx="37.5" cy="57" rx="${rx}" ry="${ry}" fill="${c}" opacity="${op}"/>`);
    if (a.cheeks === 'round') o += both(line('M34 60.5 Q37.5 63.5 41 61', d, 1, 'opacity="0.6"'));
  }
  if (a.freckles !== 'none') {
    let f = [[36, 54.5], [39.5, 55.6], [37.8, 57.6], [42.5, 54.6]];
    if (a.freckles === 'many') f = f.concat([[34.6, 57], [41.6, 57.6], [39.6, 59.6], [36, 60], [45.5, 55.6]]);
    const g = dots(f, 0.75, mix(a.skin, -0.27));
    o += both(g) + (a.freckles === 'many' ? dots([[48.6, 51.6], [51.4, 52]], 0.7, mix(a.skin, -0.27)) : '');
  }
  const mole = { left: [36, 60], right: [64, 60], lip: [58.5, 58.6], chin: [55, h.cy - 4.5], brow: [62, 35.5] }[a.mole];
  if (mole) o += dot(mole[0], mole[1], 1.25, '#5B3426');
  if (a.dimples) o += both(line('M37.8 60.5 Q36.4 62.5 37.8 64.5', d, 1.3));
  if (a.chinDetail === 'cleft') o += line(`M50 ${h.cy - 4.5} L50 ${h.cy - 1.6}`, d, 1.3);
  if (a.chinDetail === 'round') o += line(`M45.5 ${h.cy - 4} Q50 ${h.cy - 6.4} 54.5 ${h.cy - 4}`, d, 1.1);
  if (a.chinDetail === 'double') o += line(`M41 ${h.cy - 1.6} Q50 ${h.cy + 4.4} 59 ${h.cy - 1.6}`, d, 1.3);
  if (a.eyeBags >= 1) o += both(line('M37.5 52.2 Q41 54.4 44.5 52.2', d, 1));
  if (a.eyeBags >= 2) o += both(line('M38 54 Q41 56 44 54', d, 0.9, 'opacity="0.7"'));
  if (a.wrinkles >= 1) {
    const x = 50 - h.W;
    o += both(line(`M43.5 54.5 Q40 58.5 41.5 63.5 M${x + 3.5} 45.5 L${x + 1.2} 44.4 M${x + 3.5} 48 L${x + 1.2} 48.6`, d, 1.2));
  }
  if (a.wrinkles >= 2) o += line('M40.5 31.5 Q50 29.5 59.5 31.5 M42.5 34.6 Q50 33 57.5 34.6', d, 1.2);
  if (a.wrinkles >= 3) o += line('M44 28.6 Q50 27.4 56 28.6 M48.8 40 L48.4 43 M51.2 40 L51.6 43', d, 1.1)
    + both(line('M36 61 Q35 64 36.8 67', d, 1.1));
  return o;
}

// ---------------------------------------------------------------- eyes, brows
function eyes(a) {
  const y = 47.5 + a.eyeHeight * 0.7;
  const x = 41 - a.eyeSpacing * 0.7;
  const s = 1 + a.eyeSize * 0.13;
  const c = a.eyeColor;
  const ink = '#111111';
  const shine = (r = 0.9) => dot(1, -1, r, '#fff');
  // Highlights stay on the same side for both eyes: the right eye is mirrored without them.
  const eye = (shape) => {
    switch (shape) {
      case 'big': return [`<ellipse rx="4.7" ry="5" fill="#fff" stroke="${ink}" stroke-width="0.8"/>${dot(0, 0.3, 3, c)}${dot(0, 0.3, 1.5, ink)}`, shine(1.1)];
      case 'almond': return [`<path d="M-5.2 0.8 Q-1 -4.6 4.8 0.4 Q0 4 -5.2 0.8 Z" fill="#fff"/>${dot(0, 0, 2.5, c)}${dot(0, 0, 1.2, ink)}${line('M-5.2 0.8 Q-1 -4.6 4.8 0.4', ink, 1.3)}`, shine(0.8)];
      case 'tall': return [`<ellipse rx="2.7" ry="3.9" fill="${c}"/>`, dot(0.9, -1.6, 1, '#fff')];
      case 'sleepy': return [`${dot(0, 0.6, 2.9, c)}<path d="M-4.4 -3 H4.4 V0 Q0 -1.2 -4.4 0 Z" fill="${mix(a.skin, -0.06)}"/>${line('M-4.4 0 Q0 -1.2 4.4 0', ink, 1.2)}`, dot(0.9, 0.9, 0.7, '#fff')];
      case 'droopy': return [`${dot(0, 0.2, 2.8, c)}${line('M-4.8 1.6 Q-2 -3.6 3.6 -2.2', ink, 1.3)}`, shine()];
      case 'upturned': return [`${dot(0, 0.2, 2.8, c)}${line('M-5.2 -2.8 Q-1.5 -3.8 3.4 -1', ink, 1.3)}`, shine()];
      case 'happy': return [line('M-4 1.4 Q0 -4.2 4 1.4', ink, 2.1), ''];
      case 'squint': return [line('M-3.8 0 Q0 1.6 3.8 0', ink, 2.2), ''];
      case 'small': return [dot(0, 0, 2.1, c), dot(0.6, -0.7, 0.65, '#fff')];
      default: return [dot(0, 0, 2.9, c), shine()];
    }
  };
  let lash = '';
  if (a.lashes >= 1) lash += line('M-3 -2.2 L-5.2 -3.6', ink, 1.1);
  if (a.lashes >= 2) lash += line('M-1.4 -3.2 L-2.6 -5.2 M-3.6 -0.8 L-6 -1.4', ink, 1.1);
  const lid = HEX.test(a.eyeshadow) ? `<path d="M-5.4 0 Q-1 -7 5 -0.6 Q0 -3.4 -5.4 0 Z" fill="${a.eyeshadow}" opacity="0.65"/>` : '';
  const one = (cx, mirror, shape) => {
    const [body, hi] = eye(shape);
    return `<g transform="translate(${cx} ${y}) scale(${s})"><g transform="scale(${mirror ? -1 : 1} 1)">${lid}${body}${lash}</g>${hi}</g>`;
  };
  if (a.eyeShape === 'wink') return one(x, false, 'dot') + one(100 - x, true, 'happy');
  return one(x, false, a.eyeShape) + one(100 - x, true, a.eyeShape);
}

function brows(a, hairColor) {
  if (a.browShape === 'none') return '';
  const c = HEX.test(a.browColor) ? a.browColor : mix(hairColor, -0.2);
  const w = Math.max(0.7, 1.9 + a.browThickness * 0.5);
  const y = a.eyeHeight * 0.7 - a.browHeight * 0.8;
  const x = -a.eyeSpacing * 0.7;
  const d = {
    soft: 'M36 40 Q41 37.3 45 39.5', straight: 'M36 39 L45.2 39', arched: 'M35.6 40.6 L40 36.6 L45.4 39.4',
    round: 'M36 40.6 Q40.5 34.6 45 40', slanted: 'M36 37.4 Q41 37.4 45.4 41', worried: 'M36 40.8 Q40 39 44.8 36.8',
    bushy: 'M35.4 40 Q41 36.4 45.6 39.4', long: 'M33.8 41.4 Q40 36 46 39.2', unibrow: 'M35.6 40 Q42 36.8 50.4 40',
  }[a.browShape] ?? 'M36 40 Q41 37.3 45 39.5';
  let one = line(d, c, a.browShape === 'bushy' ? w + 1.5 : w);
  if (a.browShape === 'bushy') one += line('M37 39.6 L36 37 M40 38.4 L39.4 35.8 M43 38.4 L43.2 36', c, 1.1);
  return both(`<g transform="translate(${a.browShape === 'unibrow' ? 0 : x} ${y})">${one}</g>`);
}

// ---------------------------------------------------------------- nose, mouth
function nose(a) {
  const d = mix(a.skin, -0.25);
  const f = mix(a.skin, -0.08);
  const s = 1 + a.noseSize * 0.13;
  const body = {
    soft: line('M48 50 Q50 56 52 54', d, 1.8),
    button: `<ellipse cx="50" cy="53.4" rx="2.7" ry="2.1" fill="${f}"/>${line('M47.6 54 Q50 56.4 52.4 54', d, 1.5)}`,
    round: dot(50, 53, 3.7, f) + line('M46.8 54.6 Q50 58 53.2 54.6', d, 1.5),
    straight: line('M48.6 45 L48 54 Q50 55.8 52.4 54.6', d, 1.6),
    long: line('M48.4 43.5 L47.4 55.4 Q50 58.4 53 56', d, 1.7),
    wide: line('M45 54.4 Q45.4 51.8 47.2 53 M55 54.4 Q54.6 51.8 52.8 53 M47 55 Q50 57 53 55', d, 1.6),
    hooked: line('M48.6 43.5 Q53.8 47.4 53 52 Q53 56.6 48.4 55.6', d, 1.8),
    pointed: p('M49 45 L54.6 55 L48 55.6 Z', f) + line('M49.4 46 L54.6 55 L48.4 55.8', d, 1.5),
    upturned: line('M51.6 46 Q49.8 50 47.4 51.8 Q47.6 55 52 54.4', d, 1.7),
    nostrils: dots([[48, 54.4], [52, 54.4]], 0.95, d),
  }[a.noseShape] ?? '';
  return `<g transform="translate(50 52) scale(${s}) translate(-50 -52)">${body}</g>`;
}

function mouth(a, h) {
  const lip = HEX.test(a.lips) ? a.lips : null;
  const c = lip ?? '#8A3B32';
  const w = lip ? 2.9 : 2.2;
  const inside = '#7A2A24';
  const open = 'M41.5 60 Q50 62 58.5 60 Q57 69.5 50 69.5 Q43 69.5 41.5 60 Z';
  const teeth = p('M43 60.6 Q50 62.4 57 60.6 L56.3 63.4 Q50 64.8 43.7 63.4 Z', '#fff');
  const rim = lip ? line(open, lip, 1.7) : '';
  const m = {
    soft: line('M43 62 Q50 67 57 62', c, w),
    big: line('M40.5 60.5 Q50 69.5 59.5 60.5', c, w) + line('M39.6 61.2 L41.2 59.6 M60.4 61.2 L58.8 59.6', c, 1.5),
    small: line('M46 62.4 Q50 65.4 54 62.4', c, w),
    neutral: line('M44 63 L56 63', c, w),
    smirk: line('M43.5 63.6 Q51 65.4 57.4 60.4', c, w),
    pout: p('M45 62.8 Q47.6 60 50 61.6 Q52.4 60 55 62.8 Q50 67.6 45 62.8 Z', lip ?? '#C4685C') + line('M45.4 62.9 Q50 64 54.6 62.9', mix(c, -0.12), 0.9),
    full: p('M42 62 Q46.6 59.2 50 61 Q53.4 59.2 58 62 Q50 70 42 62 Z', lip ?? '#C4685C') + line('M42.6 62.1 Q50 64.8 57.4 62.1', mix(c, -0.14), 1),
    wide: p(open, inside) + teeth + rim,
    laugh: p('M40 58.6 Q50 61 60 58.6 Q59 71 50 71 Q41 71 40 58.6 Z', inside) + p('M41.6 59.4 Q50 61.4 58.4 59.4 L57.6 62.6 Q50 64.2 42.4 62.6 Z', '#fff')
      + `<ellipse cx="50" cy="68.4" rx="4.6" ry="2.2" fill="#D9695F"/>` + (lip ? line('M40 58.6 Q50 61 60 58.6 Q59 71 50 71 Q41 71 40 58.6 Z', lip, 1.6) : ''),
    teeth: p('M42 60.4 Q50 62.4 58 60.4 Q56.4 67.6 50 67.6 Q43.6 67.6 42 60.4 Z', '#fff', `stroke="${c}" stroke-width="1.5"`),
    gap: p(open, inside) + p('M43.4 60.7 Q46.5 61.6 49 61.6 L48.8 65 L44.4 64 Z M56.6 60.7 Q53.5 61.6 51 61.6 L51.2 65 L55.6 64 Z', '#fff') + rim,
    braces: p('M42 60.4 Q50 62.4 58 60.4 Q56.4 67.6 50 67.6 Q43.6 67.6 42 60.4 Z', '#fff', `stroke="${c}" stroke-width="1.3"`) + line('M43.6 63.4 Q50 65 56.4 63.4', '#8A97A5', 0.9) + dots([[46, 64], [50, 64.4], [54, 64]], 0.95, '#6B7886'),
    tongue: line('M42.5 61 Q50 65.5 57.5 61', c, w) + p('M48.6 63.6 L55 62.6 Q56 69 52.2 69 Q48.8 69 48.6 63.6 Z', '#E2766B'),
  }[a.mouthShape] ?? '';
  const y = a.mouthHeight * 0.7 + (h.cy - 72) * 0.45;
  return `<g transform="translate(50 ${y}) scale(${1 + a.mouthWidth * 0.1} 1) translate(-50 0)">${m}</g>`;
}

// ---------------------------------------------------------------- facial hair
function beard(a, h, hairColor) {
  if (a.beard === 'none') return '';
  const c = HEX.test(a.beardColor) ? a.beardColor : hairColor;
  const dy = (h.cy - 72);
  const my = a.mouthHeight * 0.7 + dy * 0.45;
  const L = 50 - h.W; const R = 50 + h.W;
  const jl = 50 - h.J; const jr = 50 + h.J;
  const jawMask = (drop, inner) => `M${L} 49 C${L} 53 ${jl - 0.4} 56 ${jl - 0.3} 60 C${jl} ${h.cy - 3} ${50 - h.C - 2} ${h.cy + drop} 50 ${h.cy + drop} `
    + `C${50 + h.C + 2} ${h.cy + drop} ${jr} ${h.cy - 3} ${jr + 0.3} 60 C${jr + 0.4} 56 ${R} 53 ${R} 49 Q${R - 2} ${inner} 59 ${inner} Q50 ${inner - 2.4} 41 ${inner} Q${L + 2} ${inner} ${L} 49 Z`;
  const must = {
    thin: 'M42 59.4 Q46 57.4 50 58.6 Q54 57.4 58 59.4 Q54 59.8 50 59.8 Q46 59.8 42 59.4 Z',
    thick: 'M39.5 60.8 Q44 54.6 50 57.6 Q56 54.6 60.5 60.8 Q55 61.8 50 60.2 Q45 61.8 39.5 60.8 Z',
    handlebar: 'M50 57.6 Q44 55.4 40 60 Q37.4 61.4 36.4 57.4 Q34.6 64.4 41 63 Q46 61.8 50 60 Q54 61.8 59 63 Q65.4 64.4 63.6 57.4 Q62.6 61.4 60 60 Q56 55.4 50 57.6 Z',
    walrus: 'M38.5 65.6 Q39 56 50 57 Q61 56 61.5 65.6 Q57 61.8 50 62.2 Q43 61.8 38.5 65.6 Z',
  };
  const m = (k) => `<g transform="translate(0 ${my})">${p(must[k], c)}</g>`;
  const hole = `<g transform="translate(0 ${my})"><ellipse cx="50" cy="63.4" rx="8" ry="3.4" fill="${a.skin}"/></g>`;
  const goat = p(`M43 ${h.cy - 5} Q50 ${h.cy - 7.4} 57 ${h.cy - 5} Q57 ${h.cy + 4} 50 ${h.cy + 4.6} Q43 ${h.cy + 4} 43 ${h.cy - 5} Z`, c);
  const sides = both(p(`M${L - 0.4} 43 L${L + 3.4} 44 L${L + 3.8} 58 L${L + 0.6} 55 Z`, c));
  switch (a.beard) {
    case 'stubble': return p(jawMask(0, 57), c, 'opacity="0.28"');
    case 'heavy_stubble': return p(jawMask(0, 56), c, 'opacity="0.5"') + `<g opacity="0.55">${m('thick')}</g>`;
    case 'mustache_thin': return m('thin');
    case 'mustache': return m('thick');
    case 'handlebar': return m('handlebar');
    case 'walrus': return m('walrus');
    case 'goatee': return goat;
    case 'van_dyke': return goat + m('thin');
    case 'soul_patch': return p(`M48.4 ${h.cy - 6} H51.6 L50 ${h.cy - 2} Z`, c);
    case 'circle': return `<g transform="translate(0 ${my})">${line('M42.5 61 Q42 70 50 70.6 Q58 70 57.5 61', c, 2.8)}</g>` + m('thick');
    case 'chinstrap': return line(`M${L + 0.8} 46 Q${L + 0.4} 55 ${jl + 1} 60 Q${jl + 3} ${h.cy - 1.4} 50 ${h.cy - 1} Q${jr - 3} ${h.cy - 1.4} ${jr - 1} 60 Q${R - 0.4} 55 ${R - 0.8} 46`, c, 2.6);
    case 'sideburns': return sides;
    case 'mutton': return both(p(`M${L - 0.4} 43 L${L + 3.4} 44 Q${L + 4} 55 ${L + 10} 58 Q${L + 11} 66 ${jl + 4} 65 Q${jl - 1} 60 ${L - 0.4} 43 Z`, c));
    case 'short': return p(jawMask(1.2, 58.6), c) + hole + m('thick');
    case 'full': return p(jawMask(5, 57.6), c) + hole + m('thick');
    case 'long': return p(jawMask(5, 57.6), c) + p(`M37 ${h.cy - 4} Q38 ${h.cy + 16} 50 ${h.cy + 19} Q62 ${h.cy + 16} 63 ${h.cy - 4} Z`, c)
      + hole + m('thick') + line(`M45 ${h.cy + 3} Q45.5 ${h.cy + 9} 48 ${h.cy + 13} M55 ${h.cy + 3} Q54.5 ${h.cy + 9} 52 ${h.cy + 13}`, mix(c, -0.12), 1.2);
    default: return '';
  }
}

// ---------------------------------------------------------------- hair (drawn for a head of half width 20)
// `f` is the fill (plain or gradient), `d` a darker tone for strands.
function hairTop(a, f, d) {
  const hairline = 'Q65 30.5 50 29.5 Q35 30.5';
  switch (a.hairTop) {
    case 'buzz': return p(`M29.8 46 Q28.6 22.4 50 22.4 Q71.4 22.4 70.2 46 Q68 34 61 31.6 Q50 29.6 39 31.6 Q32 34 29.8 46 Z`, f, 'opacity="0.62"');
    case 'short': return p('M29.4 47 Q26.6 20 50 19.4 Q73.4 20 70.6 47 L68.6 45.6 Q68 35 61 31 Q50 34 39 31 Q32 35 31.4 45.6 Z', f);
    case 'side_part': return p('M29.4 47 Q25.6 20 46 18.2 Q75 15.6 70.6 47 L68.6 45.6 Q68.4 37 65 32.6 Q50 34 39.4 26 Q37.6 33 31.6 37.4 L31.4 45.6 Z', f) + line('M39.4 26 Q41 21.8 45 19.6', d, 1.2);
    case 'crop': return p('M29.6 47 Q28.4 41 30.6 36 L32.4 47 Z M70.4 47 Q71.6 41 69.4 36 L67.6 47 Z', d)
      + p('M30.6 41 Q29.4 31 33.6 27 Q33.6 21.6 38.8 22.6 Q41 17.4 46 20 Q50 16.4 54 20 Q58.4 17.4 61.4 21.6 Q66.6 20.8 66.6 27 Q70.6 31 69.4 41 Q66 34 59 32 Q50 34 41 32 Q34 34 30.6 41 Z', f)
      + line('M40 27.5 L42.5 23.5 M46.5 27 L49 22.5 M53.5 27 L56 22.5 M60.5 28 L62.5 24.5', d, 1.3);
    case 'spiky': return p('M29.4 47 L27.6 33 L32 31 L30.4 21.6 L38.4 23.6 L40.6 13.6 L47 20.4 L52 12 L56.4 20.4 L63.6 14.4 L63.8 23.4 L70.6 21.4 L68.8 30.6 L72.6 33 L70.6 47 L68.6 45 Q67 35 61 31.4 L55 34.6 L49.6 31 L43.6 34.6 L39 31.4 Q33 35 31.4 45 Z', f);
    case 'messy': return p('M29.4 48 L26.4 41 L29 38 L25.6 30 L31 29 L30 20.6 L37 21.6 L40 15 L46 18.4 L53 13.6 L56 18.4 L63.4 16.4 L64.4 22.4 L71.4 23.6 L69.6 30 L74.4 34 L71 39 L73 44 L70.6 48 L68.6 44 Q67 40 64.6 36 L60 38 L56 32.6 L50 37 L45.6 32 L39.6 36.6 L36.6 33 Q32.6 37 31.4 45 Z', f);
    case 'back': return p('M29.4 47 Q25.6 16.4 50 16 Q74.4 16.4 70.6 47 L69 44 Q66 30 50 28.6 Q34 30 31 44 Z', f) + line('M37 31 Q36 24 40 19.6 M45 28.4 Q44.4 22 47 17.8 M55 28.4 Q55.6 22 53 17.8 M63 31 Q64 24 60 19.6', d, 1.1);
    case 'quiff': return p('M29.4 47 Q26.4 26 34.6 20 Q43 8.6 60 11.4 Q71 14 67.4 21.6 Q73.4 28 70.6 47 L68.6 45 Q68 33 62.4 28.8 Q48 32.4 38 29 Q32 34 31.4 45 Z', f) + line('M39 25.6 Q46 17 58 16.6 M46 27 Q52 20.6 63 20.6', d, 1.2);
    case 'wavy': return p('M29 48.6 Q24.6 38 28.6 31 Q27.6 21.6 36.6 20.4 Q43 13.4 51 17.4 Q60 13.4 65.4 20.4 Q73.6 22.4 71.6 32 Q75.6 39 71 48.6 Q69.4 44.6 69 40 Q65.8 37 65 32 Q59 35.4 54 30 Q47 36.4 41 31 Q36 33 35 37 Q31.4 40 31 45.6 Z', f) + line('M38 27 Q42 21 48 23 M54 24 Q60 19.6 65 25', d, 1.2);
    case 'curly': return dots([[31, 40, 5.4], [30.6, 32.6, 6.4], [36, 26, 7], [44, 22, 7.2], [53, 21.4, 7.4], [61.6, 24.6, 7], [68, 31, 6.4], [69, 39.6, 5.4], [41, 29, 5], [50, 28, 5.4], [59, 29.4, 5]], 6, f)
      + line('M33 31 Q36 27.6 38.6 31 M44 24 Q47 20.6 49.6 24.4 M56 25 Q59 21.6 61.6 25.6 M65 34 Q67 31 69.6 34', d, 1.1);
    case 'afro': return p('M30 46 Q26 40 28 32 Q32 19 50 19 Q68 19 72 32 Q74 40 70 46 Q68 31.6 50 30.6 Q32 31.6 30 46 Z', f)
      + dots([[36, 25], [44, 22.6], [52, 24.4], [60, 23], [66, 29], [32, 32]], 0.9, d);
    case 'middle': return p('M50 18.8 Q27 15.6 28.8 49 L31.2 47.4 Q33 34.4 50 24.6 Q67 34.4 68.8 47.4 L71.2 49 Q73 15.6 50 18.8 Z', f) + line('M50 19.6 L50 24.4', d, 1.1);
    case 'pulled': return p(`M30 45 Q29 20.4 50 20 Q71 20.4 70 45 ${hairline} 30 45 Z`, f) + line('M36.6 32 Q41 25 48 21.6 M63.4 32 Q59 25 52 21.6 M50 28.8 L50 21.6', d, 1.1);
    case 'receding': return p('M29.4 47 Q26.6 26 36 21.4 Q50 16.4 64 21.4 Q73.4 26 70.6 47 L68.6 45 Q68.2 36 66 30.6 Q60 21.6 55.6 26.8 Q50 30 44.4 26.8 Q40 21.6 34 30.6 Q31.8 36 31.4 45 Z', f);
    case 'crown': return both(p('M29.6 50 Q24.4 43 28 34 Q30 30.6 33.4 31.6 Q31.6 38 32.6 48 Z', f));
    case 'crown_top': return both(p('M29.6 50 Q24.4 43 28 34 Q30 30.6 33.4 31.6 Q31.6 38 32.6 48 Z', f)) + line('M46 25 Q46.4 21 44.6 19 M50 24.6 Q50.4 20.4 50 17.6 M54 25 Q54 21 56 19.4', a.hairColor, 1.3);
    case 'combover': return both(p('M29.6 50 Q24.4 43 28 34 Q30 30.6 33.4 31.6 Q31.6 38 32.6 48 Z', f)) + line('M31 33 Q42 21.6 66 27.6 M31.6 31 Q42 19 64 24.6 M32.6 35 Q44 25 67 31', a.hairColor, 1.7);
    case 'bowl': return p('M28.6 48 Q26.6 19 50 18.4 Q73.4 19 71.4 48 Q70 42 68 39.4 Q60 37 50 37 Q40 37 32 39.4 Q30 42 28.6 48 Z', f) + line('M37 26.6 Q50 21.6 63 26.6', mix(a.hairColor, 0.16), 1.8, 'opacity="0.8"');
    default: return '';
  }
}

function fringe(a, f, d) {
  switch (a.fringe) {
    case 'straight': return p('M31 41 Q30 24 50 22.6 Q70 24 69 41 Q60 38.4 50 38.4 Q40 38.4 31 41 Z', f) + line('M41 38 L41.6 32 M50 37.8 L50 31.6 M59 38 L58.4 32', d, 1);
    case 'side': return p('M62.6 23 Q56 36.4 31 43.4 Q28.4 27 43 22 Q55 18.8 62.6 23 Q69.6 29 69.4 43 Q66.4 32 62.6 23 Z', f) + line('M58 26 Q50 34 38 37.6', d, 1);
    case 'curtain': return p('M50 22.6 Q45 36.4 31.2 45 Q28.4 25 50 21.4 Q71.6 25 68.8 45 Q55 36.4 50 22.6 Z', f);
    case 'wispy': return p('M32.6 27 L34.6 40.6 L38.6 30 L42 39.6 L45.8 29 L50 39.6 L54.2 29 L58 39.6 L61.4 30 L65.4 40.6 L67.4 27 Q50 17 32.6 27 Z', f);
    case 'short': return p('M32.4 35.4 Q33 24 50 22.6 Q67 24 67.6 35.4 L62 33 L58 35 L54 32.8 L50 35 L46 32.8 L42 35 L38 33 Z', f);
    case 'curly': return dots([[35, 34], [41, 32.4], [47, 34], [53, 32.6], [59, 34], [65, 34]], 4.4, f) + line('M39 33 Q41 30.6 43.4 33 M51 33 Q53 30.6 55.4 33', d, 1);
    case 'lock': return p('M46 23 Q57 25 56 32 Q55 38 48.6 38.4 Q52 34 48.6 30.6 Q46 27.6 46 23 Z', f);
    default: return '';
  }
}

const lockL = (y, x = 25) => `M31.6 33 Q${x - 0.6} 38 ${x} ${y} Q30 ${y + 4} 35 ${y} L33 50 Z`;
function braid(x, f, d, tie) {
  let o = '';
  for (let i = 0; i < 6; i++) o += `<ellipse cx="${x + (i % 2 ? 0.9 : -0.9)}" cy="${60 + i * 5}" rx="${4.6 - i * 0.25}" ry="3.6" fill="${f}" stroke="${d}" stroke-width="0.7"/>`;
  return o + `<rect x="${x - 2.6}" y="88" width="5.2" height="2.6" rx="1.2" fill="${tie}"/>` + p(`M${x - 2.4} 90.4 L${x + 2.4} 90.4 L${x + 1} 97 L${x - 1.6} 96 Z`, f);
}

// back: behind the shoulders; side: over the clothes, behind the face.
function hairLength(a, f, d) {
  const tie = a.headwearColor;
  const none = { back: '', side: '' };
  const afro = a.hairTop === 'afro' ? dots([[50, 32, 25], [28, 40, 9], [72, 40, 9]], 9, f) : '';
  const r = (() => {
    switch (a.hairLength) {
      case 'nape': return { back: p('M34 32 Q25.4 44 27.4 58 Q29 66.6 36 69 L64 69 Q71 66.6 72.6 58 Q74.6 44 66 32 Z', f), side: '' };
      case 'bob': return { back: p('M26 46 Q25 21 50 19 Q75 21 74 46 L75 66 Q68 70 62 66 L38 66 Q32 70 25 66 Z', f), side: both(p(lockL(66), f)) };
      case 'round_bob': return { back: p('M27 40 Q18 66 34 69 L66 69 Q82 66 73 40 Z', f), side: both(p('M31.6 33 Q21 44 22.6 60 Q26 70 36.4 67 Q32 60 33 50 Z', f)) };
      case 'lob': return { back: p('M26 44 L24 78 L76 78 L74 44 Z', f), side: both(p(lockL(78, 24), f) + line('M29 48 L28.6 74', d, 0.9)) };
      case 'flick': return { back: p('M27 44 L26 74 L74 74 L73 44 Z', f), side: both(p('M31.6 33 Q24 42 25.6 62 Q25.6 72 17.6 75 Q29 81 35.4 70 L33 50 Z', f)) };
      case 'long': return { back: p('M27 44 Q26 22 50 20 Q74 22 73 44 L77 100 L23 100 Z', f), side: both(p('M31.6 33 Q24 42 23.4 66 L22 96 Q29 99 34.6 95 Q35.4 74 33 50 Z', f) + line('M28.6 50 Q27.6 72 28 92', d, 0.9)) };
      case 'long_wavy': return { back: p('M27 42 L20 100 L80 100 L73 42 Z', f), side: both(p('M31.6 33 Q22 40 25 50 Q17.6 58 22.6 67 Q16 76 21.6 84 Q18 92 23 98 L35 97 Q38 89 34.4 82 Q38.6 74 34.4 67 Q36 58 33 50 Z', f) + line('M28.6 48 Q25 57 28.6 66 Q25 76 28.6 84 Q27 90 28.6 95', d, 1)) };
      case 'long_curly': return { back: dots([[27, 44], [24, 56], [23, 68], [24, 80], [26, 92], [73, 44], [76, 56], [77, 68], [76, 80], [74, 92], [36, 72], [64, 72]], 9, f), side: both(dots([[29.6, 41, 5.6], [27, 50, 6], [26, 60, 6.6], [27.4, 70, 6.8], [28, 81, 6.8], [30, 91, 6.4]], 6, f) + line('M24 58 Q27 54.6 29.6 58.6 M24.6 70 Q27.6 66.6 30.4 70.6 M25.6 82 Q28.6 78.6 31.4 82.6', d, 1)) };
      case 'pony_side': return { back: '', side: p('M66 58 Q78 60 77 74 Q77 90 69 97 Q63 88 66 76 Q68 68 63 62 Z', f) + line('M71 66 Q73 80 69.6 90', d, 1) + `<rect x="64.4" y="58" width="6" height="4" rx="2" fill="${tie}" transform="rotate(35 67 60)"/>` };
      case 'pony_high': return { back: p('M56 21 Q62 7 76 14 Q92 24 84 48 Q82 58 77 63 Q78 44 70 34 Q64 26 56 25 Z', f) + line('M66 17 Q82 24 80 50', d, 1.1) + `<rect x="56" y="16.4" width="7" height="5" rx="2" fill="${tie}" transform="rotate(35 59 19)"/>`, side: '' };
      case 'pigtails': return { back: both(p('M31 42 Q18 34 12 46 Q7 60 16 72 Q22 66 22 58 Q24 50 31 49 Z', f) + line('M24 44 Q14 50 16 64', d, 1) + dot(28.4, 45, 2.6, tie)), side: '' };
      case 'bun_high': return { back: dot(50, 14.6, 9, f) + line('M44 14 Q50 8.6 56 14 M45.4 17.6 Q50 13 54.6 17.6', d, 1), side: '' };
      case 'bun_messy': return { back: dots([[44, 15, 6], [51, 10.6, 6.4], [57, 15.6, 6], [50, 17, 6.4]], 6, f) + line('M42 9 L39 5.6 M58.6 9.4 L62 6.6 M62.6 17 L67 16.4', a.hairColor, 1.4), side: '' };
      case 'bun_low': return { back: dot(71, 61, 8.4, f) + line('M66 60 Q71 55 76 60.6', d, 1), side: '' };
      case 'buns': return { back: both(dot(33, 20, 8, f) + line('M28.6 20 Q33 15 37.6 20', d, 1)), side: '' };
      case 'braids': return { back: '', side: both(p('M31.6 40 Q25 48 25 60 L32.6 60 L33 50 Z', f) + braid(28.4, f, d, tie)) };
      case 'braid_side': return { back: '', side: p('M66 54 Q76 54 76 62 L67.6 62 Z', f) + braid(71.6, f, d, tie) };
      case 'mullet': return { back: p('M34 32 Q25.4 44 26 58 Q25.6 72 20.6 80 Q30 78 34 82 L66 82 Q70 78 79.4 80 Q74.4 72 74 58 Q74.6 44 66 32 Z', f), side: '' };
      default: return none;
    }
  })();
  return { back: afro + r.back, side: r.side };
}

function hairDefs(a, id) {
  const c = a.hairColor; const c2 = a.hairColor2;
  const grad = (vec, stops) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" ${vec}>${stops.map(([o, col]) => `<stop offset="${o}" stop-color="${col}"/>`).join('')}</linearGradient>`;
  switch (a.hairEffect) {
    case 'roots': return grad('x1="0" y1="16" x2="0" y2="44"', [[0.3, c2], [0.75, c]]);
    case 'tips': return grad('x1="0" y1="42" x2="0" y2="92"', [[0, c], [0.8, c2]]);
    case 'temples': return grad('x1="26" y1="0" x2="74" y2="0"', [[0.1, c2], [0.26, c], [0.74, c], [0.9, c2]]);
    case 'streaks': return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="9" height="100" patternTransform="rotate(8)"><rect width="9" height="100" fill="${c}"/><rect x="2" width="2.4" height="100" fill="${c2}" opacity="0.85"/><rect x="6.6" width="0.9" height="100" fill="${c2}" opacity="0.7"/></pattern>`;
    case 'salt': return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="7" height="8" patternTransform="rotate(12)"><rect width="7" height="8" fill="${c}"/><path d="M1.4 0.6 V4 M4.8 3.6 V7.4 M3 5.6 V7.6 M6.4 0.2 V2" stroke="${c2}" stroke-width="1" stroke-linecap="round"/></pattern>`;
    case 'split': return grad('x1="26" y1="0" x2="74" y2="0"', [[0.5, c], [0.5, c2]]);
    default: return '';
  }
}

// ---------------------------------------------------------------- glasses
function glasses(a, h) {
  if (a.glasses === 'none') return '';
  const c = a.glassesColor;
  const w = Math.max(0.7, 2 + a.glassesThickness * 0.45);
  const lens = { clear: ['#ffffff', 0.12], tint: ['#8A5A2B', 0.4], blue: ['#4A90D9', 0.35], sun: ['#111111', 0.93] }[a.lens] ?? ['#ffffff', 0.22];
  const st = `fill="${lens[0]}" fill-opacity="${lens[1]}" stroke="${c}" stroke-width="${w}" stroke-linejoin="round"`;
  const rect = (x, y, ww, hh, r) => `<rect x="${x}" y="${y}" width="${ww}" height="${hh}" rx="${r}" ${st}/>`;
  const thin = `fill="${lens[0]}" fill-opacity="${Math.max(0.2, lens[1])}" stroke="${c}" stroke-width="0.6" stroke-opacity="0.7"`;
  const shapes = { // left lens, left outer x, bridge y
    round: [`<circle cx="41" cy="47.5" r="6.8" ${st}/>`, 34.2, 47],
    big_round: [`<circle cx="40.4" cy="48.6" r="8.6" ${st}/>`, 31.8, 47],
    oval: [`<ellipse cx="41" cy="47.8" rx="7.2" ry="5" ${st}/>`, 33.8, 47],
    rect: [rect(33.4, 42.4, 14, 10, 2), 33.4, 45.6],
    thin_rect: [rect(33.4, 44, 14, 7, 1.8), 33.4, 46],
    square: [rect(32.6, 41, 15, 13.4, 3), 32.6, 45.6],
    semi_round: [rect(33.4, 41.6, 14, 11.6, 4.8), 33.4, 46],
    panto: [`<path d="M33.6 43 Q41 40.4 47.8 43 Q48.4 54.4 41 54.6 Q33.6 54.4 33.6 43 Z" ${st}/>`, 33.6, 45],
    cat_eye: [`<path d="M31.4 40.8 Q40 41.4 47.6 44 Q47.6 53 40.6 53 Q34 53 31.4 40.8 Z" ${st}/>`, 32, 45.4],
    aviator: [`<path d="M33.4 43 Q40 41.4 47.6 43.4 Q47.6 55.6 40.6 55.4 Q34 54.4 33.4 43 Z" ${st}/>`, 33.4, 44],
    hexagon: [`<path d="M36.8 41.8 H45 L48.2 47.6 L45 53.4 H36.8 L33.6 47.6 Z" ${st}/>`, 33.6, 47],
    browline: [`<rect x="33.4" y="42.6" width="14" height="10" rx="4" fill="${lens[0]}" fill-opacity="${lens[1]}" stroke="${c}" stroke-width="0.9"/>${line('M33 43.4 Q40 41.4 47.6 43.6', c, w + 1.4)}`, 33, 44.6],
    half_rim: [`<rect x="33.4" y="42.8" width="14" height="8.8" rx="2.4" ${thin}/>${line('M33.6 47 V43 H47.2 V47', c, w)}`, 33.4, 45],
    rimless: [`<rect x="33.2" y="42.6" width="14.4" height="9.4" rx="2.6" ${thin}/>`, 33.2, 45.4],
    half_moon: [`<path d="M34 49 H47.4 Q47 55.6 40.8 55.6 Q34.6 55.6 34 49 Z" ${st}/>`, 34, 50],
  };
  const g = shapes[a.glasses];
  if (!g) return '';
  const [left, ox, by] = g;
  const s = 1 + a.glassesSize * 0.06;
  const xEar = 50 - (h.W + 0.4) / s;
  const shine = a.lens === 'sun' ? both('') + line('M36 45 L39.4 44.4 M54.6 45 L58 44.4', 'rgba(255,255,255,0.55)', 1.2) : '';
  const bw = Math.max(0.8, w * 0.8);
  return `<g transform="translate(50 ${47.5 + a.eyeHeight * 0.7 + a.glassesLow * 1.1}) scale(${s}) translate(-50 -47.5)">${both(left + line(`M${ox} ${by - 0.6} L${Math.min(ox, xEar)} ${by - 1.6}`, c, bw))}${line(`M47.4 ${by} Q50 ${by - 1.8} 52.6 ${by}`, c, bw)}${shine}</g>`;
}

// ---------------------------------------------------------------- clothes
function clothes(a, id) {
  const t = a.topColor; const t2 = a.topColor2;
  const s = 32 + a.build * 1.8;
  const body = `M${50 - s} 104 Q${50 - s} 78 50 76 Q${50 + s} 78 ${50 + s} 104 Z`;
  const dk = mix(t, -0.13); const lt = mix(t, 0.12);
  const skinD = mix(a.skin, -0.1);
  const pat = (w, h, inner, tr = '') => `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${w}" height="${h}" ${tr}>${inner}</pattern>`;
  const def = {
    stripes: pat(10, 7, `<rect width="10" height="3" fill="${t2}"/>`),
    thin_stripes: pat(10, 4.4, `<rect width="10" height="1.3" fill="${t2}"/>`),
    vertical: pat(6, 10, `<rect width="1.6" height="10" fill="${t2}"/>`),
    dots: pat(7, 7, dot(2, 2, 1.3, t2) + dot(5.5, 5.5, 1.3, t2)),
    check: pat(9, 9, `<rect width="4.5" height="9" fill="${t2}" opacity="0.45"/><rect width="9" height="4.5" fill="${t2}" opacity="0.45"/>`),
    jacquard: pat(8, 17, line('M0 4 L4 0.8 L8 4 M0 12 L4 15.2 L8 12', t2, 1.2) + dot(4, 8, 1.3, t2) + dot(0, 8, 0.8, t2) + dot(8, 8, 0.8, t2), 'y="79"'),
    flowers: pat(13, 13, dots([[4, 2.4], [5.6, 4], [4, 5.6], [2.4, 4], [10.5, 8.9], [12.1, 10.5], [10.5, 12.1], [8.9, 10.5]], 1.35, t2) + dot(4, 4, 1, '#F4D03F') + dot(10.5, 10.5, 1, '#F4D03F')),
    hearts: pat(9, 9, p('M4.5 7 L1.8 4 Q1.6 1.8 3.4 1.9 Q4.3 2 4.5 3 Q4.7 2 5.6 1.9 Q7.4 1.8 7.2 4 Z', t2)),
  }[a.pattern] ?? '';
  const fill = (c) => p(body, c) + (def ? p(body, `url(#${id})`) : '');
  const nw = 6 + a.build * 0.45;
  const neck = `<rect x="${50 - nw}" y="62" width="${nw * 2}" height="17" rx="4" fill="${mix(a.skin, -0.12)}"/>`;
  const buttons = (c, y0 = 90) => dots([[50, y0], [50, y0 + 6]], 0.9, c);
  const flaps = (c) => p('M41.6 76.2 L46.4 75.6 L50 83 L44.4 87 Z M58.4 76.2 L53.6 75.6 L50 83 L55.6 87 Z', c, `stroke="${mix(c, -0.16)}" stroke-width="0.6"`);
  const open = p('M44 75.6 L50 85 L56 75.6 Z', skinD);
  const v = p('M42 76.4 L50 89 L58 76.4 Z', skinD);
  let base = fill(t); let over = '';
  switch (a.top) {
    case 'vneck': over = v + line('M42 76.8 L50 89 L58 76.8', dk, 1.8); break;
    case 'boat': over = p('M33 80 Q50 94 67 80 Q60 76.4 50 76.2 Q40 76.4 33 80 Z', skinD) + line('M33 80 Q50 94 67 80', dk, 1.5); break;
    case 'tank': base = p(body, mix(a.skin, -0.03)) + `<g>${p('M35 79 L39.6 77.6 Q41 88 50 88 Q59 88 60.4 77.6 L65 79 Q65 90 72 95 L72 104 H28 L28 95 Q35 90 35 79 Z', t)}${def ? p('M35 79 L39.6 77.6 Q41 88 50 88 Q59 88 60.4 77.6 L65 79 Q65 90 72 95 L72 104 H28 L28 95 Q35 90 35 79 Z', `url(#${id})`) : ''}</g>`; break;
    case 'polo': over = open + p('M48.4 84 H51.6 V94 H48.4 Z', dk) + flaps(lt) + buttons(t2, 88); break;
    case 'shirt': over = open + line('M50 84 V100', dk, 1) + flaps(lt) + buttons(dk, 90); break;
    case 'sweater': over = line('M42 78 Q50 85 58 78', dk, 3.6) + line('M44 79 L44.8 80.8 M47.4 80.6 L47.8 82.4 M52.6 80.6 L52.2 82.4 M56 79 L55.2 80.8', lt, 0.8); break;
    case 'turtleneck': over = `<rect x="${49.2 - nw}" y="70" width="${nw * 2 + 1.6}" height="10" rx="3.4" fill="${dk}"/>` + line(`M${50 - nw + 1} 74.6 H${50 + nw - 1}`, t, 1); break;
    case 'hoodie': over = p('M34.6 79 Q38 73 43.6 74 Q50 84 56.4 74 Q62 73 65.4 79 Q58 92 50 92 Q42 92 34.6 79 Z', dk) + p('M43.6 75 Q50 85 56.4 75 L55 74 H45 Z', skinD) + line('M45.6 87 V96 M54.4 87 V95', t2, 1.4); break;
    case 'blazer': over = p('M40 77 L50 101 L60 77 Z', t2) + p('M45.5 76.4 L50 84.6 L54.5 76.4 Z', skinD) + p('M41 76.4 L46 76 L49 85.4 L44 84 Z M59 76.4 L54 76 L51 85.4 L56 84 Z', mix(t2, 0.08), `stroke="${mix(t2, -0.12)}" stroke-width="0.5"`) + p('M38 78.6 L49 101 L42 101 L31.6 83 Z M62 78.6 L51 101 L58 101 L68.4 83 Z', dk) + line('M38 79 L49 100 M62 79 L51 100', lt, 0.9); break;
    case 'cardigan': over = p('M41 77 L50 102 L59 77 Z', t2) + p('M43.6 76 Q50 84.6 56.4 76 Z', skinD) + line('M41 77.4 L49 101 M59 77.4 L51 101', dk, 2.4) + dots([[47.4, 92], [49, 97]], 0.9, lt); break;
    case 'overalls': base = p(body, t2); over = line('M42.6 78 Q50 84 57.4 78', mix(t2, -0.14), 1.6) + p('M35 79.4 L40 78 L41.4 88 H58.6 L60 78 L65 79.4 L64 104 H36 Z', t) + (def ? p('M41 88 H59 L62 104 H38 Z', `url(#${id})`) : '') + dots([[40, 89.4], [60, 89.4]], 1.5, '#E8B923') + line('M44 94 H56', lt, 1); break;
    case 'ski': over = p(`M${50 - s + 3} 90 Q${53 - s + 3} 79 50 77 Q${47 + s - 3} 79 ${50 + s - 3} 90 L50 86 Z`, t2) + `<rect x="${48.6 - nw}" y="71.6" width="${nw * 2 + 2.8}" height="9" rx="3.6" fill="${dk}"/>` + line('M50 73 V102', '#ECF0F1', 1.5); break;
    case 'puffer': over = line(`M${52 - s} 88 Q50 83 ${48 + s} 88 M${51 - s} 95 Q50 90 ${49 + s} 95`, dk, 1.6) + `<rect x="${48.6 - nw}" y="71" width="${nw * 2 + 2.8}" height="9.4" rx="4" fill="${lt}"/>` + line('M50 73 V102', dk, 1.4); break;
    case 'apron': over = line('M42 78 Q50 85 58 78', dk, 1.8) + line('M41 77.4 L40 86 M59 77.4 L60 86', t2, 2) + p('M38 85 H62 L65 104 H35 Z', t2) + line('M44 92 H56 V97 H44 Z', mix(t2, -0.16), 1); break;
    case 'tracksuit': over = `<rect x="${48.8 - nw}" y="72" width="${nw * 2 + 2.4}" height="8.4" rx="3" fill="${t2}"/>` + line('M50 74 V102', t2, 1.5) + both(line(`M${56 - s} 86 L${54 - s} 103 M${59 - s} 85 L${57.4 - s} 103`, t2, 1.3)); break;
    default: over = p('M42.4 76.6 Q50 85.6 57.6 76.6 Z', skinD) + line('M42 77 Q50 85.6 58 77', dk, 1.8);
  }
  return { def, svg: base + neck + over };
}

// ---------------------------------------------------------------- accessories
function neckwear(a) {
  const c = a.neckwearColor; const dk = mix(c, -0.12);
  switch (a.neckwear) {
    case 'scarf': return p('M31 76 Q50 85 69 76 L71 84.6 Q50 94 29 84.6 Z', c) + p('M58 86 L65 101 L55.6 101 L52.6 88 Z', dk) + line('M36 81 Q50 88.4 64 81', dk, 1);
    case 'foulard': return p('M39 76 Q50 84 61 76 L62 81 Q56 86 50 86 Q44 86 38 81 Z', c) + p('M50 84 L42 93 L48.4 94 L50 88 L51.6 94 L58 93 Z', dk) + dot(50, 85, 2.2, c);
    case 'tie': return p('M47.6 82 H52.4 L51.4 86 L54 100 H46 L48.6 86 Z', c) + line('M47.4 91 L52 88.6 M47 97 L53 94', dk, 1.1);
    case 'bow_tie': return p('M50 83.4 L41.6 79 V88 Z M50 83.4 L58.4 79 V88 Z', c) + `<rect x="48" y="81.4" width="4" height="4.2" rx="1.2" fill="${dk}"/>`;
    case 'chain': return line('M41.6 78 Q50 93 58.4 78', c, 1.1) + dot(50, 86.6, 1.7, c);
    case 'heart': return line('M41.6 78 Q50 92 58.4 78', '#D9B13B', 1) + p('M50 90.6 L46.8 87 Q46.6 84.4 48.6 84.6 Q49.8 84.8 50 86 Q50.2 84.8 51.4 84.6 Q53.4 84.4 53.2 87 Z', c);
    case 'pearls': return dots([[41.6, 79], [43.6, 82], [46.4, 84.2], [50, 85], [53.6, 84.2], [56.4, 82], [58.4, 79]], 1.75, '#FBF7EE') + line('M41 80.6 Q50 90 59 80.6', '#CDBFA6', 0.5);
    case 'beads': return dots([[40.6, 80], [42.6, 84], [45.8, 87.4], [50, 88.6], [54.2, 87.4], [57.4, 84], [59.4, 80]], 2.3, c);
    case 'lanyard': return line('M38.6 79 L50 94 L61.4 79', c, 2.4) + `<rect x="43.6" y="89.4" width="12.8" height="9.6" rx="1.5" fill="#fff" stroke="${c}" stroke-width="1.3"/>` + line('M46 93 H54 M46 95.6 H51', '#7F8C8D', 0.9);
    case 'medal': return p('M43 79 L50 92 L57 79 L53.6 78 L50 85 L46.4 78 Z', c) + dot(50, 93, 4, '#E8B923', 'stroke="#B8860B" stroke-width="0.9"');
    case 'headphones': return line('M38 82 Q36 72 41 71 M62 82 Q64 72 59 71', c, 3) + both(`<rect x="33.6" y="79" width="7" height="10" rx="3.2" fill="${dk}"/>`);
    default: return '';
  }
}

function earrings(a, x) {
  const c = a.earringColor;
  const e = {
    stud: dot(x, 56, 1.7, c),
    hoop: `<circle cx="${x - 0.4}" cy="59.6" r="3.6" fill="none" stroke="${c}" stroke-width="1.4"/>`,
    big_hoop: `<circle cx="${x - 0.6}" cy="62" r="6" fill="none" stroke="${c}" stroke-width="1.4"/>`,
    pearl: dot(x, 57, 2.3, '#FBF7EE', 'stroke="#CDBFA6" stroke-width="0.5"'),
    drop: line(`M${x} 56 V60`, c, 0.9) + p(`M${x} 59 Q${x - 2.8} 64.6 ${x} 65.4 Q${x + 2.8} 64.6 ${x} 59 Z`, c),
    star: p(`M${x} 55 L${x + 1.1} 57.6 L${x + 3.4} 58 L${x + 1.6} 59.8 L${x + 2.2} 62.4 L${x} 61 L${x - 2.2} 62.4 L${x - 1.6} 59.8 L${x - 3.4} 58 L${x - 1.1} 57.6 Z`, c),
  }[a.earrings];
  if (a.earrings === 'single') return dot(x, 56, 1.7, c);
  return e ? both(e) : '';
}

const BARE_TOPS = ['none', 'buzz', 'crown', 'crown_top', 'combover'];
const HATS_COVERING = ['beanie', 'beanie_plain', 'cap', 'cap_back', 'beret', 'straw', 'santa', 'helmet', 'bucket', 'flat_cap'];
function headwear(a) {
  const c = a.headwearColor; const dk = mix(c, -0.12); const lt = mix(c, 0.13);
  switch (a.headwear) {
    case 'beanie': return p('M28.6 40 Q28 15 50 14.4 Q72 15 71.4 40 Z', c) + line('M40 34 Q39 23 44 16.4 M50 34 V15.6 M60 34 Q61 23 56 16.4', dk, 1) + `<rect x="26.6" y="33.6" width="46.8" height="8" rx="4" fill="${lt}"/>` + dot(50, 12, 5.4, '#fff');
    case 'beanie_plain': return p('M28.6 40 Q28 13 50 13 Q72 13 71.4 40 Z', c) + `<rect x="27" y="32.6" width="46" height="8.6" rx="3" fill="${dk}"/>`;
    case 'cap': return p('M29.4 38 Q29 18 50 17.6 Q71 18 70.6 38 Z', c) + p('M46 34.6 Q66 31.6 82 38.4 Q82 42 76 41.4 Q62 37.6 46 39.6 Z', dk) + dot(50, 17.8, 1.7, dk);
    case 'cap_back': return p('M29.4 38 Q29 17.6 50 17.4 Q71 17.6 70.6 38 Q60 34.4 50 34.4 Q40 34.4 29.4 38 Z', c) + line('M30 37 Q50 31.4 70 37', dk, 2.2) + p('M42.6 33.6 Q50 25 57.4 33.6 Z', dk);
    case 'beret': return p('M27 33.6 Q20 22 36 17 Q56 10 72 19 Q80 26 72 33.6 Q50 28.6 27 33.6 Z', c) + line('M29 33.4 Q50 28.6 71 33.4', dk, 2.6) + line('M53 14.4 L54.6 10.6', dk, 1.8);
    case 'straw': return `<ellipse cx="50" cy="34" rx="35" ry="6.4" fill="${dk}"/>` + p('M33 33 Q32 14 50 14 Q68 14 67 33 Q50 37 33 33 Z', c) + p('M32.8 28 Q50 32 67.2 28 L67 33 Q50 37 33 33 Z', '#5A3A28');
    case 'bucket': return p('M34 20 Q50 15 66 20 L69 32 L78 41 Q50 34 22 41 L31 32 Z', c) + line('M31 32 Q50 27.4 69 32', dk, 1.5);
    case 'flat_cap': return p('M28.6 36 Q28 18 52 17.4 Q73 18 74 33 Q78 37 74 39.4 Q62 33.6 44 34.6 Q34 35 28.6 36 Z', c) + line('M44 34 Q62 33 74.6 38.6', dk, 2.2);
    case 'santa': return p('M29 37 Q30 14 52 11 Q74 9 82 32 Q74 25 68 25 Q71 31 71 37 Z', '#D62F2F') + `<rect x="26.6" y="33" width="46.8" height="8.4" rx="4.2" fill="#fff"/>` + dot(82, 34, 5, '#fff');
    case 'helmet': return p('M27.4 46 Q24.6 14 50 13.6 Q75.4 14 72.6 46 L68.6 46 Q69 36 66 34 H34 Q31 36 31.4 46 Z', c) + line('M42 18.6 V25 M50 17.4 V24.4 M58 18.6 V25', dk, 2.2) + `<rect x="30.6" y="25.6" width="38.8" height="9.4" rx="4.6" fill="#2B2B2B"/><rect x="33.2" y="27.2" width="33.6" height="6" rx="3" fill="#7FDBFF"/>`;
    case 'ski_goggles': return `<rect x="28.6" y="22.6" width="42.8" height="11.6" rx="5.6" fill="${c}" stroke="#222" stroke-width="1.6"/><rect x="32.6" y="24.8" width="34.8" height="7.2" rx="3.6" fill="#7FDBFF" opacity="0.9"/>` + line('M37 30 L41 26.4', '#fff', 1.3);
    case 'sunglasses_up': return both(`<rect x="34" y="22.6" width="14" height="8.4" rx="3.6" fill="#1B1B1B" stroke="${c}" stroke-width="1.2"/>`) + line('M47 25.6 H53', c, 1.6);
    case 'headband': return p('M29.8 37 Q34 26 50 25.4 Q66 26 70.2 37 L69.6 31.6 Q65 20.6 50 20 Q35 20.6 30.4 31.6 Z', c);
    case 'bandana': return p('M29.4 37 Q30 19 50 18.6 Q70 19 70.6 37 Q50 27.4 29.4 37 Z', c) + p('M70 34 L79 31 L76 37 L80 41 L70 38 Z', dk) + dots([[38, 26.6], [46, 23], [54, 25.4], [62, 27]], 1.1, '#fff');
    case 'bow': return p('M65 22.6 L56.6 17.4 V28 Z M65 22.6 L73.4 17.4 V28 Z', c) + dot(65, 22.6, 2.4, dk);
    case 'clip': return `<rect x="59.4" y="27" width="10" height="3" rx="1.5" fill="${c}" transform="rotate(38 64 28)"/>`;
    case 'flower': return dots([[66, 24.6], [70, 27.4], [68.4, 32], [63.6, 32], [62, 27.4]], 2.8, c) + dot(66, 28.8, 2.3, '#F4D03F');
    case 'crown': return p('M35 25 L33 11.6 L41.6 18 L50 8.6 L58.4 18 L67 11.6 L65 25 Q50 21.6 35 25 Z', '#E8B923') + dots([[50, 19], [41, 20.6], [59, 20.6]], 1.5, c);
    default: return '';
  }
}

// Small emblem in the corner: the fastest cue at 34 px.
function prop(a) {
  const ic = {
    ski: line('M-5 5 L4 -6 M-1 6.6 L7 -3.6', '#D35400', 1.8) + line('M-5 5 Q-6.6 5.4 -6.6 3.6 M-1 6.6 Q-2.6 7.4 -3 5.6', '#D35400', 1.5),
    heart: p('M0 6 L-5.8 -0.4 Q-6.4 -5.4 -2.8 -5 Q-0.6 -4.8 0 -2.4 Q0.6 -4.8 2.8 -5 Q6.4 -5.4 5.8 -0.4 Z', '#E74C3C'),
    book: p('M0 -3.6 Q-3 -5.6 -6.6 -4.4 V4.6 Q-3 3.4 0 5.4 Q3 3.4 6.6 4.6 V-4.4 Q3 -5.6 0 -3.6 Z', '#3B7DD8') + line('M0 -3.4 V5', '#fff', 1),
    football: dot(0, 0, 6.2, '#fff', 'stroke="#222" stroke-width="1.1"') + p('M0 -2.6 L2.6 -0.8 L1.6 2.2 H-1.6 L-2.6 -0.8 Z', '#222') + line('M0 -2.6 V-6 M2.6 -0.8 L5.8 -2 M1.6 2.2 L3.6 5 M-1.6 2.2 L-3.6 5 M-2.6 -0.8 L-5.8 -2', '#222', 0.9),
    gamepad: `<rect x="-7" y="-4" width="14" height="8.6" rx="4.2" fill="#5B4B8A"/>` + line('M-4.6 0.2 H-1.6 M-3.1 -1.3 V1.7', '#fff', 1.2) + dots([[2.6, 1.4], [4.6, -0.8]], 1, '#fff'),
    music: dots([[-3.4, 4], [3.6, 2.6]], 2.3, '#222') + line('M-1.4 4 V-5 L5.6 -6.2 V2.6', '#222', 1.4),
    coffee: p('M-5.6 -2 H3.4 V2 Q3.4 5.6 -1 5.6 Q-5.6 5.6 -5.6 2 Z', '#7B4B2A') + line('M3.6 -0.6 Q7 -0.6 6 2 Q5.4 3.4 3.2 3.2 M-3 -4 Q-4 -5.2 -3 -6.4 M0.4 -4 Q-0.6 -5.2 0.4 -6.4', '#7B4B2A', 1.1),
    wine: p('M-3.6 -6 H3.6 Q4 0.6 0 0.8 Q-4 0.6 -3.6 -6 Z', '#8E2A44') + line('M0 1 V5.6 M-2.8 5.8 H2.8', '#8E2A44', 1.2),
    plant: line('M0 6 V-1', '#2E8B57', 1.4) + p('M0 0 Q-7 0.4 -6 -5.6 Q0 -5.4 0 0 Z M0 2 Q6.4 2 6 -3.6 Q0.4 -3.4 0 2 Z', '#2E8B57'),
    paw: dots([[-4.6, -1, 1.7], [-1.7, -4.4, 1.7], [1.7, -4.4, 1.7], [4.6, -1, 1.7]], 1.7, '#7B4B2A') + p('M0 -1 Q4.4 1.6 3.4 4.6 Q0 6.4 -3.4 4.6 Q-4.4 1.6 0 -1 Z', '#7B4B2A'),
    camera: `<rect x="-6.6" y="-3.6" width="13.2" height="8.6" rx="1.8" fill="#34495E"/><rect x="-2.4" y="-5.6" width="4.8" height="3" rx="1" fill="#34495E"/>` + dot(0, 0.8, 2.7, '#fff') + dot(0, 0.8, 1.5, '#34495E'),
    bike: `<g fill="none" stroke="#16805C" stroke-width="1.2"><circle cx="-3.9" cy="2.2" r="2.9"/><circle cx="3.9" cy="2.2" r="2.9"/><path d="M-3.9 2.2 L-1.6 -2.4 H2.4 L3.9 2.2 M-1.6 -2.4 L0.4 2.2 L2.4 -2.4 L2 -4.4 H4 M0.4 2.2 H-3.9 M-2.8 -3.6 H-0.8"/></g>`,
    tool: line('M-4.6 5 L2 -1.8', '#5D6D7E', 2.6) + p('M1 -3 Q1 -6.4 4.6 -6.4 L2.8 -4 L4.4 -2.4 L6.8 -4.2 Q6.8 -0.6 3.2 -0.4 Z', '#5D6D7E'),
    cake: `<rect x="-5.6" y="-0.6" width="11.2" height="6" rx="1.2" fill="#E59BB0"/>` + p('M-5.6 0.4 Q-3.8 3 -2 0.6 Q0 3 2 0.6 Q3.8 3 5.6 0.4 V-0.6 H-5.6 Z', '#fff', 'stroke="#C97C93" stroke-width="0.4"') + line('M0 -1 V-4', '#3B7DD8', 1.4) + dot(0, -5.4, 1.1, '#F39C12'),
    star: p('M0 -6.4 L1.9 -2.2 L6.4 -1.8 L3 1.2 L4 5.6 L0 3.2 L-4 5.6 L-3 1.2 L-6.4 -1.8 L-1.9 -2.2 Z', '#E8B923'),
    fish: p('M-5.8 0 Q-1 -5 3 0 L6.6 -3.2 V3.2 L3 0 Q-1 5 -5.8 0 Z', '#2C8FB5') + dot(-3, -0.7, 0.8, '#fff'),
  }[a.prop];
  if (!ic) return '';
  return `<g transform="translate(82 81)">${dot(0, 0, 13, '#fff', `stroke="${a.badgeColor}" stroke-width="2"`)}<g transform="scale(1.28)">${ic}</g></g>`;
}

// ---------------------------------------------------------------- portrait
/** Fill the gaps and drop anything that is not a safe value (exports may be hand edited). */
export function normalizeV2(avatar) {
  const a = { ...DEFAULT_V2 };
  for (const [k, def] of Object.entries(DEFAULT_V2)) {
    const v = avatar?.[k];
    if (v === undefined || v === null || k === 'v') continue;
    if (typeof def === 'number') { const n = Number(v); if (Number.isFinite(n)) a[k] = Math.max(-5, Math.min(5, n)); }
    else if (typeof def === 'boolean') a[k] = v === true;
    else if (COLOR_KEYS.includes(k)) { if (HEX.test(v)) a[k] = v; }
    else if (/^[a-z0-9_]+$/i.test(v) || HEX.test(v)) a[k] = v;
  }
  return a;
}

let seq = 0;
export function avatarV2String(avatar, { size = 96, viewBox = '0 0 100 100' } = {}) {
  const a = normalizeV2(avatar);
  const id = 'av2_' + (++seq);
  const h = headGeometry(a);
  const kx = h.W / 20;
  const hatOn = HATS_COVERING.includes(a.headwear);
  const vol = hatOn ? Math.min(0, a.hairVolume) : a.hairVolume;
  const hairDef = hairDefs(a, id + 'h');
  const f = hairDef ? `url(#${id}h)` : a.hairColor;
  const d = mix(a.hairColor, -0.13);
  const cl = clothes(a, id + 'p');
  const len = hairLength(a, f, d);
  const fit = (s, v = 0) => `<g transform="translate(50 46) scale(${(kx * (1 + v * 0.045)).toFixed(3)} ${(1 + v * 0.05).toFixed(3)}) translate(-50 -46)">${s}</g>`;
  const bare = BARE_TOPS.includes(a.hairTop) && !hatOn; // long hair must not close over a bald head
  const hair = (s) => (s ? `<g${hatOn ? ` clip-path="url(#${id}k)"` : ''}>${fit(a.hairFlip ? flipX(s) : s, vol)}</g>` : '');
  // Ears: the pivot stays on the head outline, whatever its width.
  const ex = 50 - h.W + (a.earsOut ? -1.8 : 0.4);
  const es = 1 + a.earSize * 0.13;
  const skinD = mix(a.skin, -0.12);
  const ear = both(`<g transform="translate(${ex} 50) rotate(${a.earsOut ? -16 : 0}) scale(${es})"><ellipse rx="4" ry="6" fill="${skinD}"/>${line('M-1.6 -2.6 Q-3 0 -1.4 2.4', mix(a.skin, -0.24), 0.9)}</g>`);
  const covers = len.side && !['pony_side', 'braid_side'].includes(a.hairLength);
  const ears = a.earsVisible || !covers;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${size}" height="${size}">
<defs><clipPath id="${id}c"><circle cx="50" cy="50" r="46"/></clipPath><clipPath id="${id}k"><rect x="-10" y="35" width="120" height="80"/></clipPath><clipPath id="${id}b"><path d="M-10 41 H${50 - h.W} L50 60 L${50 + h.W} 41 H110 V110 H-10 Z"/></clipPath>${hairDef}${cl.def}</defs>
<circle cx="50" cy="50" r="49" fill="${a.badgeColor}"/>
<g clip-path="url(#${id}c)"><rect width="100" height="100" fill="${mix(a.badgeColor, 0.32)}"/><circle cx="50" cy="50" r="46" fill="rgba(255,255,255,0.35)"/>
${bare ? `<g clip-path="url(#${id}b)">${hair(len.back)}</g>` : hair(len.back)}${cl.svg}${neckwear(a)}${ears ? '' : ear}${hair(len.side)}${ears ? ear : ''}${earrings(a, ex + 0.2)}
${p(facePath(h), a.skin)}${skinDetails(a, h)}${eyes(a)}${brows(a, a.hairColor)}${nose(a)}${beard(a, h, a.hairColor)}${mouth(a, h)}
${hair(hairTop(a, f, d) + fringe(a, f, d))}${glasses(a, h)}${fit(headwear(a))}</g>
<circle cx="50" cy="50" r="46.5" fill="none" stroke="${a.badgeColor}" stroke-width="5"/><circle cx="50" cy="50" r="49" fill="none" stroke="rgba(255,255,255,0.7)" stroke-width="1.5"/>${prop(a)}
</svg>`;
}
