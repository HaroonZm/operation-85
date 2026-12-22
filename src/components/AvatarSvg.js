/**
 * Minimalist flat avatars, fully procedural (no external assets).
 *
 *   avatarSvgString(avatar, {size}) -> '<svg …>' string (viewBox 0 0 100 100, round portrait)
 *   AvatarSvg(character, {size, badge, label}) -> HTMLElement (.avatar) with portrait + name badge
 *   avatarImage(avatar) -> HTMLImageElement (cached) to draw on canvas with g.drawImage()
 *
 * avatar fields: skin, hairStyle, hairColor, glasses, beard, topColor, accessory, badgeColor
 * optional fields: faceShape ('oval'|'rect'|'narrow'), wrinkles (0|1|2), smile ('soft'|'wide')
 * Unknown values fall back to the default look (nothing drawn / oval / soft smile).
 * Avatars with `v: 2` (made in tools/avatar-editor) use the detailed renderer in AvatarV2.js.
 */
import { avatarV2String } from './AvatarV2.js';

function shade(hex, amt) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  const ch = (s) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) + amt * 255)));
  return '#' + [ch(16), ch(8), ch(0)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

function hairBack(style, c) {
  switch (style) {
    case 'long':
      return `<path d="M27 44 Q26 22 50 20 Q74 22 73 44 L76 86 Q62 92 50 90 Q38 92 24 86 Z" fill="${c}"/>`;
    case 'bob':
      return `<path d="M26 46 Q25 21 50 19 Q75 21 74 46 L75 66 Q68 70 62 66 L38 66 Q32 70 25 66 Z" fill="${c}"/>`;
    case 'bowl':
      return `<path d="M26 56 Q23 18 50 17 Q77 18 74 56 Q71 59 67 56 L67 46 L33 46 L33 56 Q29 59 26 56 Z" fill="${c}"/>`;
    case 'curly':
      return [[30, 34], [38, 25], [50, 21], [62, 25], [70, 34], [73, 45], [27, 45]]
        .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="${c}"/>`).join('');
    default:
      return '';
  }
}

function hairFront(style, c) {
  switch (style) {
    case 'short':
      return `<path d="M31 42 Q30 22 50 21 Q70 22 69 42 Q66 32 58 31 Q48 34 38 31 Q33 34 31 42 Z" fill="${c}"/>`;
    case 'grey_short':
      return `<path d="M31 40 Q31 24 50 23 Q69 24 69 40 Q65 33 56 32 Q47 30 40 33 Q34 34 31 40 Z" fill="${c}"/>
              <path d="M31 40 Q30 46 32 50 L33 41 Z M69 40 Q70 46 68 50 L67 41 Z" fill="${c}"/>`;
    case 'crop_textured': {
      const d = shade(c, -0.2);
      return `<path d="M30 46 Q29 41 31 37 L33 47 Z M70 46 Q71 41 69 37 L67 47 Z" fill="${d}"/>
              <path d="M31 41 Q30 31 34 27 Q34 22 39 23 Q41 18 46 20.5 Q50 17 54 20.5 Q58 18 61 22 Q66 21 66 27 Q70 31 69 41 Q66 34 59 32 Q50 34 41 32 Q34 34 31 41 Z" fill="${c}"/>
              <path d="M40 27.5 L42.5 23.5 M46.5 27 L49 22.5 M53.5 27 L56 22.5 M60.5 28 L62.5 24.5" stroke="${d}" stroke-width="1.4" stroke-linecap="round" fill="none"/>`;
    }
    case 'bowl':
      return `<path d="M29 45 Q28 20 50 19 Q72 20 71 45 Q70 41 68 39 Q60 36.5 50 36.5 Q40 36.5 32 39 Q30 41 29 45 Z" fill="${c}"/>
              <path d="M36 27 Q50 22 64 27" stroke="${shade(c, 0.18)}" stroke-width="2" fill="none" stroke-linecap="round" opacity="0.8"/>`;
    case 'bald':
      return `<path d="M30 46 Q29 39 32 37 L33 49 Z M70 46 Q71 39 68 37 L67 49 Z" fill="${c}"/>`;
    case 'bob':
      return `<path d="M30 44 Q32 24 50 23 Q68 24 70 44 Q60 30 44 33 Q36 35 30 44 Z" fill="${c}"/>`;
    case 'long':
      return `<path d="M31 44 Q33 23 50 22 Q67 23 69 44 Q62 31 50 30 Q38 31 31 44 Z" fill="${c}"/>`;
    case 'bun':
      return `<circle cx="50" cy="16" r="9" fill="${c}"/>
              <path d="M31 42 Q31 23 50 22 Q69 23 69 42 Q63 30 50 29 Q37 30 31 42 Z" fill="${c}"/>`;
    case 'curly':
      return [[36, 30], [45, 26], [55, 26], [64, 30]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7" fill="${c}"/>`).join('');
    case 'cap':
      return `<path d="M30 38 Q30 20 50 20 Q70 20 70 38 Z" fill="${c}"/>
              <path d="M48 36 L80 38 Q80 42 70 42 L48 40 Z" fill="${shade(c, -0.15)}"/>`;
    default:
      return '';
  }
}

function glasses(type) {
  switch (type) {
    case 'round':
      return `<g fill="rgba(255,255,255,0.25)" stroke="#2b2b2b" stroke-width="2"><circle cx="41" cy="47" r="6.5"/><circle cx="59" cy="47" r="6.5"/></g>
              <path d="M47.5 47 L52.5 47" stroke="#2b2b2b" stroke-width="2"/>`;
    case 'rect':
      return `<g fill="rgba(255,255,255,0.25)" stroke="#1f2937" stroke-width="2.2"><rect x="33" y="42" width="14" height="10" rx="2"/><rect x="53" y="42" width="14" height="10" rx="2"/></g>
              <path d="M47 46 L53 46" stroke="#1f2937" stroke-width="2.2"/>`;
    case 'rimless_rect':
      return `<g fill="rgba(255,255,255,0.18)" stroke="#9AA3AD" stroke-width="1.3"><rect x="33" y="42.5" width="14.5" height="9.5" rx="2.5"/><rect x="52.5" y="42.5" width="14.5" height="9.5" rx="2.5"/></g>
              <path d="M47.5 45.5 Q50 44 52.5 45.5 M33 45 L30 44.5 M67 45 L70 44.5" stroke="#9AA3AD" stroke-width="1.3" fill="none"/>`;
    case 'semi_round':
      return `<g fill="rgba(255,255,255,0.22)" stroke="#3B2A20" stroke-width="2"><rect x="33.5" y="41.5" width="14" height="11.5" rx="4.6"/><rect x="52.5" y="41.5" width="14" height="11.5" rx="4.6"/></g>
              <path d="M47.5 46 Q50 44.5 52.5 46" stroke="#3B2A20" stroke-width="2" fill="none"/>`;
    case 'sunglasses':
      return `<g fill="#111"><rect x="32" y="42" width="15" height="10" rx="4"/><rect x="53" y="42" width="15" height="10" rx="4"/></g>
              <path d="M47 45 L53 45" stroke="#111" stroke-width="2.5"/>
              <path d="M35 44 L40 44" stroke="rgba(255,255,255,0.5)" stroke-width="1.5"/>`;
    default:
      return '';
  }
}

// Solid black eyes for everyone (tiny white highlight keeps them alive at small sizes).
function eyes(glassesType, hairColor) {
  if (glassesType === 'sunglasses') return '';
  const brow = hairColor ? shade(hairColor, -0.35) : '#3b2f2a';
  return `<circle cx="41" cy="47.5" r="2.9" fill="#111"/><circle cx="59" cy="47.5" r="2.9" fill="#111"/>
          <circle cx="42" cy="46.5" r="0.9" fill="#fff"/><circle cx="60" cy="46.5" r="0.9" fill="#fff"/>
          <path d="M36 40 Q41 37.5 45 39.5 M55 39.5 Q59 37.5 64 40" stroke="${brow}" stroke-width="1.9" fill="none" stroke-linecap="round"/>`;
}

// Face silhouette: oval (default), rect (longer, squarer jaw), narrow (finer features).
function face(shape, skin) {
  switch (shape) {
    case 'rect':
      return `<path d="M30 44 Q30 23 50 23 Q70 23 70 44 L70 57 Q69.5 70 59 73.5 Q50 75.5 41 73.5 Q30.5 70 30 57 Z" fill="${skin}"/>`;
    case 'narrow':
      return `<ellipse cx="50" cy="48" rx="18.5" ry="24.5" fill="${skin}"/>`;
    default:
      return `<ellipse cx="50" cy="48" rx="20" ry="24" fill="${skin}"/>`;
  }
}

// 1 = smile lines + crow's feet, 2 = + forehead lines (hidden by fringes, which is fine).
function wrinkles(level, skin) {
  const n = Number(level) || 0;
  if (n <= 0) return '';
  const c = shade(skin, -0.22);
  let out = `<g stroke="${c}" stroke-width="1.3" fill="none" stroke-linecap="round">
      <path d="M43.5 54.5 Q40 58.5 41.5 63.5 M56.5 54.5 Q60 58.5 58.5 63.5"/>
      <path d="M33.5 45.5 L31 44.5 M33.5 48 L31 48.5 M66.5 45.5 L69 44.5 M66.5 48 L69 48.5"/>`;
  if (n >= 2) out += `<path d="M40 31 Q50 29 60 31 M42 34.5 Q50 33 58 34.5"/>`;
  return out + '</g>';
}

function mouth(type) {
  if (type === 'wide') {
    return `<path d="M41.5 60 Q50 62 58.5 60 Q57 69.5 50 69.5 Q43 69.5 41.5 60 Z" fill="#7A2A24"/>
            <path d="M43 60.6 Q50 62.4 57 60.6 L56.3 63.2 Q50 64.6 43.7 63.2 Z" fill="#fff"/>`;
  }
  return `<path d="M43 62 Q50 67 57 62" stroke="#8a3b32" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
}

function beard(type, c, skin) {
  switch (type) {
    case 'stubble':
      return `<path d="M33 54 Q34 70 50 73 Q66 70 67 54 Q62 64 50 64 Q38 64 33 54 Z" fill="${c}" opacity="0.35"/>`;
    case 'full':
      return `<path d="M31 50 Q31 76 50 78 Q69 76 69 50 Q66 62 58 62 Q50 60 42 62 Q34 62 31 50 Z" fill="${c}"/>
              <path d="M44 63 Q50 66 56 63" stroke="${shade(skin, -0.3)}" stroke-width="2" fill="none"/>`;
    case 'mustache':
      return `<path d="M40 60 Q45 55 50 58 Q55 55 60 60 Q55 61 50 60 Q45 61 40 60 Z" fill="${c}"/>`;
    default:
      return '';
  }
}

function accessory(type, top, skin = '#E7B08C') {
  switch (type) {
    case 'scarf':
      return `<path d="M32 78 Q50 86 68 78 L70 85 Q50 93 30 85 Z" fill="#F4D03F"/>
              <path d="M58 84 L64 99 L56 99 L53 86 Z" fill="#E1B12C"/>`;
    case 'beanie':
      return `<path d="M29 40 Q29 16 50 15 Q71 16 71 40 Z" fill="${shade(top, -0.1)}"/>
              <rect x="27" y="35" width="46" height="8" rx="4" fill="${shade(top, 0.15)}"/>
              <circle cx="50" cy="13" r="5" fill="#fff"/>`;
    case 'poupet_lanyard':
      return `<path d="M38 80 L50 96 L62 80" stroke="#E74C3C" stroke-width="3" fill="none"/>
              <rect x="44" y="91" width="12" height="9" rx="1.5" fill="#fff" stroke="#E74C3C" stroke-width="1.5"/>`;
    case 'apron':
      return `<path d="M38 82 L62 82 L64 100 L36 100 Z" fill="#fff" opacity="0.9"/>`;
    case 'alpine_polo':
      return `<path d="M42 79 L50 90 L58 79" fill="#fff"/>
              <path d="M44 80 L50 88 L56 80" fill="${top}"/>
              <path d="M58 92 L66 92 L62 86 Z" fill="#fff"/>`;
    case 'blazer_shirt':
      return `<path d="M40 77 L50 100 L60 77 Z" fill="#BFD9F2"/>
              <path d="M45.5 76.5 L50 85 L54.5 76.5 Z" fill="${shade(skin, -0.12)}"/>
              <path d="M41 76.5 L46 76 L49 85.5 L44 84 Z M59 76.5 L54 76 L51 85.5 L56 84 Z" fill="#DCEBFA"/>
              <path d="M38 79 L49 100 L42 100 L32 83 Z M62 79 L51 100 L58 100 L68 83 Z" fill="${shade(top, -0.08)}"/>
              <path d="M38 79 L49 100 M62 79 L51 100" stroke="${shade(top, 0.12)}" stroke-width="1" fill="none"/>`;
    case 'ski_goggles':
      return `<rect x="30" y="22" width="40" height="11" rx="5.5" fill="#E67E22" stroke="#222" stroke-width="2"/>
              <rect x="33" y="24" width="34" height="7" rx="3.5" fill="#7FDBFF" opacity="0.85"/>`;
    case 'earrings':
      return `<circle cx="29" cy="58" r="2.6" fill="#F4D03F"/><circle cx="71" cy="58" r="2.6" fill="#F4D03F"/>`;
    default:
      return '';
  }
}

/** Raw SVG markup for a round portrait. */
let clipSeq = 0;
export function avatarSvgString(avatar, { size = 96 } = {}) {
  if (avatar.v === 2) return avatarV2String(avatar, { size });
  const a = avatar;
  const skinD = shade(a.skin, -0.12);
  const earX = a.faceShape === 'narrow' ? 31.5 : 29.5;
  const cid = 'avc' + (++clipSeq);   // unique clipPath id: several inline SVGs can share the DOM
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}">
  <defs><clipPath id="${cid}"><circle cx="50" cy="50" r="46"/></clipPath></defs>
  <circle cx="50" cy="50" r="49" fill="${a.badgeColor}"/>
  <g clip-path="url(#${cid})">
    <rect width="100" height="100" fill="${shade(a.badgeColor, 0.32)}"/>
    <circle cx="50" cy="50" r="46" fill="rgba(255,255,255,0.35)"/>
    ${hairBack(a.hairStyle, a.hairColor)}
    <path d="M18 104 Q18 78 50 76 Q82 78 82 104 Z" fill="${a.topColor}"/>
    <rect x="44" y="64" width="12" height="14" rx="4" fill="${skinD}"/>
    <ellipse cx="${earX}" cy="50" rx="4" ry="6" fill="${skinD}"/>
    <ellipse cx="${100 - earX}" cy="50" rx="4" ry="6" fill="${skinD}"/>
    ${face(a.faceShape, a.skin)}
    <ellipse cx="38" cy="57" rx="4" ry="2.5" fill="#E8826F" opacity="0.3"/>
    <ellipse cx="62" cy="57" rx="4" ry="2.5" fill="#E8826F" opacity="0.3"/>
    ${wrinkles(a.wrinkles, a.skin)}
    ${eyes(a.glasses, a.hairColor)}
    <path d="M48 50 Q50 56 52 54" stroke="${shade(a.skin, -0.25)}" stroke-width="1.8" fill="none" stroke-linecap="round"/>
    ${mouth(a.smile)}
    ${beard(a.beard, a.hairColor, a.skin)}
    ${hairFront(a.hairStyle, a.hairColor)}
    ${glasses(a.glasses)}
    ${accessory(a.accessory, a.topColor, a.skin)}
  </g>
  <circle cx="50" cy="50" r="46.5" fill="none" stroke="${a.badgeColor}" stroke-width="5"/>
  <circle cx="50" cy="50" r="49" fill="none" stroke="rgba(255,255,255,0.7)" stroke-width="1.5"/>
</svg>`;
}

/**
 * Portrait + name badge element.
 * @param {object} character  entry from gameContent.characters
 * @param {{size?:number, badge?:boolean, label?:string}} opts
 */
export function AvatarSvg(character, { size = 96, badge = true, label } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'avatar';
  wrap.innerHTML = avatarSvgString(character.avatar, { size });
  if (badge) {
    const b = document.createElement('span');
    b.className = 'avatar-badge';
    b.style.background = character.avatar.badgeColor;
    b.textContent = label ?? character.name;
    if (size < 70) b.style.fontSize = '12px';
    wrap.append(b);
  }
  return wrap;
}

const imgCache = new Map();
/** Cached HTMLImageElement for canvas drawing (check img.complete before drawing). */
export function avatarImage(avatar) {
  const key = JSON.stringify(avatar);
  let img = imgCache.get(key);
  if (!img) {
    img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(avatarSvgString(avatar, { size: 200 }));
    imgCache.set(key, img);
  }
  return img;
}
