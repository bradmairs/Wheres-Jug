// Generates the built-in banner art for every map: public/img/maps/<map-id>.svg
// Run with: node scripts/generate-map-art.mjs
// Each scene is a stylised silhouette illustration (no game assets), so the app looks
// complete out of the box. Admins can swap in real screenshots from the Admin page.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'img', 'maps');
const W = 1280;
const H = 720;

function rng(seed) {
  let a = [...seed].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r1 = (n) => Math.round(n * 10) / 10;

// ---------------------------------------------------------------- shared pieces
const stars = (rand, n, maxY = 420, color = '#fff') => Array.from({ length: n }, () => {
  const o = r1(0.25 + rand() * 0.75);
  return `<circle cx="${r1(rand() * W)}" cy="${r1(rand() * maxY)}" r="${r1(0.6 + rand() * 1.6)}" fill="${color}" opacity="${o}"/>`;
}).join('');

const orb = (cx, cy, r, color, glow = color) => `
  <circle cx="${cx}" cy="${cy}" r="${r * 3}" fill="${glow}" opacity=".10"/>
  <circle cx="${cx}" cy="${cy}" r="${r * 1.7}" fill="${glow}" opacity=".16"/>
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}"/>`;

const hills = (rand, baseY, amp, color, steps = 16) => {
  let d = `M0 ${H} L0 ${baseY}`;
  for (let i = 0; i <= steps; i++) {
    const x = (W / steps) * i;
    d += ` L${r1(x)} ${r1(baseY - rand() * amp)}`;
  }
  return `<path d="${d} L${W} ${H} Z" fill="${color}"/>`;
};

const fog = (y, color = '#d8dde6', op = 0.18) => `
  <ellipse cx="300" cy="${y}" rx="520" ry="60" fill="${color}" opacity="${op}" filter="url(#blur)"/>
  <ellipse cx="980" cy="${y + 20}" rx="560" ry="70" fill="${color}" opacity="${op}" filter="url(#blur)"/>
  <ellipse cx="640" cy="${y + 60}" rx="760" ry="60" fill="${color}" opacity="${op * 0.8}" filter="url(#blur)"/>`;

// A shambling zombie silhouette with glowing eyes; s = scale, flip = face left.
function zombie(x, baseY, s, eye = '#ff2b2b', flip = false, color = '#050404') {
  const t = `translate(${x} ${baseY - 120 * s}) scale(${flip ? -s : s} ${s})`;
  return `<g transform="${t}">
    <g fill="${color}">
      <circle cx="30" cy="14" r="10"/>
      <path d="M19 25 Q30 21 41 25 L45 62 L42 80 L48 120 L37 120 L31 88 L28 88 L22 120 L11 120 L17 80 L14 60 Z"/>
      <path d="M38 29 L74 35 L76 41 L40 41 Z"/>
      <path d="M33 36 L70 46 L70 52 L36 48 Z"/>
    </g>
    <circle cx="34" cy="12" r="2.2" fill="${eye}"/><circle cx="27" cy="12" r="2.2" fill="${eye}"/>
  </g>`;
}
const horde = (rand, eye, baseY = H + 4, color) => [
  zombie(70 + rand() * 60, baseY, 1.7, eye, false, color),
  zombie(250 + rand() * 80, baseY + 8, 1.25, eye, false, color),
  zombie(1150 - rand() * 60, baseY, 1.9, eye, true, color),
  zombie(960 - rand() * 80, baseY + 10, 1.3, eye, true, color),
].join('');

const windows = (rand, x, y, cols, rows, w, h, gapX, gapY, lit = '#ffcf6b', chance = 0.35) => {
  let out = '';
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const on = rand() < chance;
      out += `<rect x="${r1(x + c * (w + gapX))}" y="${r1(y + r * (h + gapY))}" width="${w}" height="${h}" fill="${on ? lit : '#0a0808'}" opacity="${on ? r1(0.55 + rand() * 0.45) : 1}"/>`;
    }
  }
  return out;
};

function frame({ sky, accent, body, eye = '#ff2b2b', fogColor, fogY = 600, noHorde = false, seed }) {
  const rand = rng(`${seed}-horde`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">
<defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">${sky.map((c, i) => `<stop offset="${r1(i / (sky.length - 1))}" stop-color="${c}"/>`).join('')}</linearGradient>
  <radialGradient id="glow" cx=".5" cy=".75" r=".6"><stop offset="0" stop-color="${accent}" stop-opacity=".45"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient>
  <radialGradient id="vig" cx=".5" cy=".45" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".85"/></radialGradient>
  <filter id="blur" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="28"/></filter>
  <filter id="soft"><feGaussianBlur stdDeviation="6"/></filter>
</defs>
<rect width="${W}" height="${H}" fill="url(#sky)"/>
<rect width="${W}" height="${H}" fill="url(#glow)"/>
${body}
${fog(fogY, fogColor)}
${noHorde ? '' : horde(rand, eye)}
<rect width="${W}" height="${H}" fill="url(#vig)"/>
</svg>
`;
}

// ---------------------------------------------------------------- scenes
const scenes = {
  'kino-der-toten': (rand) => frame({
    seed: 'kino', sky: ['#12030a', '#3a0815', '#5c1020'], accent: '#ff3b3b',
    body: `${stars(rand, 60, 260)}${orb(1040, 120, 46, '#f5e6d0', '#ff9a9a')}
      ${hills(rand, 520, 60, '#160609')}
      <path d="M330 600 L330 250 L380 230 L420 248 L470 222 L520 240 L560 210 L610 236 L660 205 L720 236 L770 214 L820 240 L870 226 L950 250 L950 600 Z" fill="#0b0306"/>
      ${[380, 470, 560, 650, 740, 830].map((x) => `<rect x="${x}" y="360" width="26" height="240" fill="#150609"/>`).join('')}
      <rect x="430" y="270" width="420" height="80" fill="#1d070c" stroke="#ffcf6b" stroke-width="3"/>
      ${Array.from({ length: 28 }, (_, i) => `<circle cx="${440 + i * 15}" cy="278" r="3.2" fill="#ffcf6b" opacity="${rand() < 0.75 ? 1 : 0.15}"/><circle cx="${440 + i * 15}" cy="342" r="3.2" fill="#ffcf6b" opacity="${rand() < 0.75 ? 1 : 0.15}"/>`).join('')}
      <text x="640" y="330" text-anchor="middle" font-family="Georgia, serif" font-size="56" font-weight="700" letter-spacing="18" fill="#ffdf9b">KINO</text>
      <path d="M560 600 L560 430 Q640 380 720 430 L720 600 Z" fill="#ff5a3c" opacity=".35"/>
      <path d="M580 600 L580 440 Q640 404 700 440 L700 600 Z" fill="#050203"/>
      <path d="M200 0 L420 600 L470 600 Z" fill="#ffd9a3" opacity=".05"/>
      <path d="M1080 0 L820 600 L870 600 Z" fill="#ffd9a3" opacity=".05"/>
      <rect x="0" y="600" width="${W}" height="120" fill="#080204"/>`,
  }),

  five: (rand) => frame({
    seed: 'five', sky: ['#020611', '#0b1a33', '#1b2f52'], accent: '#3fa3ff', eye: '#ffcc33',
    body: `${stars(rand, 90, 300)}
      <path d="M140 0 L520 520 L560 520 Z" fill="#cfe6ff" opacity=".06"/>
      <path d="M1160 0 L760 520 L800 520 Z" fill="#cfe6ff" opacity=".06"/>
      <polygon points="640,330 1060,420 960,560 320,560 220,420" fill="#0d1626" stroke="#2c4870" stroke-width="3"/>
      <polygon points="640,380 860,428 810,500 470,500 420,428" fill="#06090f" stroke="#2c4870" stroke-width="2"/>
      <polygon points="640,410 760,436 732,474 548,474 520,436" fill="#11223a"/>
      ${windows(rand, 300, 520, 26, 2, 14, 8, 11, 10, '#bfe0ff', 0.4)}
      <rect x="0" y="560" width="${W}" height="160" fill="#04070d"/>
      ${[200, 1080].map((x) => `<rect x="${x}" y="470" width="6" height="90" fill="#04070d"/><circle cx="${x + 3}" cy="468" r="5" fill="#ff2b2b"/><circle cx="${x + 3}" cy="468" r="16" fill="#ff2b2b" opacity=".25"/>`).join('')}
      <text x="640" y="200" text-anchor="middle" font-family="Courier New, monospace" font-size="30" letter-spacing="12" fill="#ff2b2b" opacity=".8">DEFCON 5</text>`,
  }),

  'dead-ops-arcade': (rand) => {
    const grid = [];
    for (let i = -14; i <= 14; i++) grid.push(`<line x1="${640 + i * 30}" y1="380" x2="${640 + i * 140}" y2="${H}" stroke="#2bff6a" stroke-width="2" opacity=".55"/>`);
    for (let j = 0; j < 9; j++) {
      const y = 380 + (j * j * 4.4);
      grid.push(`<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="#2bff6a" stroke-width="2" opacity="${0.25 + j * 0.06}"/>`);
    }
    const px = (x, y, map, color, s = 8) => map.map((row, ry) => [...row].map((c, rx) => (c === '#'
      ? `<rect x="${x + rx * s}" y="${y + ry * s}" width="${s}" height="${s}" fill="${color}"/>` : '')).join('')).join('');
    const skull = ['.#####.', '#######', '#.##.##', '#######', '.##.##.', '.#.#.#.'];
    const hero = ['..##..', '.####.', '######', '.####.', '.#..#.'];
    return frame({
      seed: 'doa', sky: ['#000000', '#03140a', '#062612'], accent: '#2bff6a', eye: '#2bff6a', fogColor: '#2bff6a', noHorde: true,
      body: `${stars(rand, 40, 360, '#7dffa6')}
        <rect x="0" y="380" width="${W}" height="340" fill="#020a05"/>${grid.join('')}
        <text x="640" y="190" text-anchor="middle" font-family="Courier New, monospace" font-weight="700" font-size="92" letter-spacing="6" fill="#ff2b2b" stroke="#ffcc33" stroke-width="3">DEAD OPS</text>
        <text x="640" y="280" text-anchor="middle" font-family="Courier New, monospace" font-weight="700" font-size="74" letter-spacing="24" fill="#2bff6a">ARCADE</text>
        ${px(600, 470, hero, '#3fa3ff', 10)}
        ${[[220, 430], [380, 560], [880, 450], [1000, 590], [140, 610], [760, 600]].map(([x, y]) => px(x, y, skull, '#c9ffd9', 7)).join('')}
        ${[[520, 440], [700, 520], [300, 500]].map(([x, y]) => `<rect x="${x}" y="${y}" width="12" height="12" fill="#ffcc33" transform="rotate(45 ${x + 6} ${y + 6})"/>`).join('')}
        ${Array.from({ length: 90 }, (_, i) => `<rect x="0" y="${i * 8}" width="${W}" height="3" fill="#000" opacity=".25"/>`).join('')}`,
    });
  },

  ascension: (rand) => frame({
    seed: 'asc', sky: ['#0b0712', '#3a1a1a', '#b5541b'], accent: '#ff8a2b',
    body: `${stars(rand, 70, 260)}
      ${hills(rand, 560, 40, '#1a0d08')}
      <g fill="#0a0605">
        <rect x="560" y="140" width="16" height="440"/><rect x="700" y="140" width="16" height="440"/>
        ${Array.from({ length: 11 }, (_, i) => `<path d="M560 ${150 + i * 40} L716 ${190 + i * 40} L716 ${196 + i * 40} L560 ${156 + i * 40} Z"/><path d="M716 ${150 + i * 40} L560 ${190 + i * 40} L560 ${196 + i * 40} L716 ${156 + i * 40} Z"/>`).join('')}
        <rect x="716" y="230" width="90" height="10"/><rect x="716" y="380" width="90" height="10"/>
        <path d="M820 580 L820 200 Q850 90 880 200 L880 580 Z"/>
        <path d="M820 520 L790 590 L820 580 Z"/><path d="M880 520 L910 590 L880 580 Z"/>
        <rect x="240" y="470" width="140" height="70" rx="10"/><path d="M250 540 L215 590 M370 540 L405 590 M310 540 L310 590" stroke="#0a0605" stroke-width="8"/>
        <rect x="290" y="440" width="40" height="30"/>
      </g>
      <polygon points="850,250 856,266 873,266 859,276 864,292 850,282 836,292 841,276 827,266 844,266" fill="#c1121f"/>
      <path d="M835 580 Q850 650 865 580 Z" fill="#ffb347" opacity=".8"/>
      <rect x="0" y="580" width="${W}" height="140" fill="#0d0605"/>`,
  }),

  'call-of-the-dead': (rand) => frame({
    seed: 'cotd', sky: ['#02080c', '#0b2a33', '#2b5c66'], accent: '#7fe9ff', eye: '#7fe9ff', fogColor: '#e8fbff',
    body: `${stars(rand, 50, 240)}
      <path d="M940 160 L0 40 L0 300 Z" fill="#fff6c9" opacity=".08"/>
      <path d="M940 160 L1280 80 L1280 240 Z" fill="#fff6c9" opacity=".06"/>
      ${hills(rand, 560, 50, '#0e2a30')}
      <g fill="#040b0d">
        <path d="M905 560 L920 190 L960 190 L975 560 Z"/><rect x="900" y="150" width="80" height="42"/><path d="M896 150 L940 110 L984 150 Z"/>
      </g>
      ${orb(940, 170, 14, '#fff6c9')}
      <g fill="#061114">
        <path d="M140 580 L220 430 L560 470 L620 580 Z" transform="rotate(-8 380 500)"/>
        <rect x="300" y="360" width="10" height="120" transform="rotate(-14 300 420)"/><rect x="430" y="370" width="10" height="110" transform="rotate(-10 430 420)"/>
      </g>
      <path d="M0 600 L180 560 L320 590 L520 555 L720 600 L900 570 L1100 600 L1280 565 L1280 720 L0 720 Z" fill="#c8eef5" opacity=".9"/>
      <path d="M0 640 L1280 620 L1280 720 L0 720 Z" fill="#9fd4de"/>
      ${Array.from({ length: 140 }, () => `<circle cx="${r1(rand() * W)}" cy="${r1(rand() * H)}" r="${r1(1 + rand() * 2.2)}" fill="#fff" opacity="${r1(0.3 + rand() * 0.6)}"/>`).join('')}`,
  }),

  'shangri-la': (rand) => frame({
    seed: 'sl', sky: ['#050a05', '#1c2a10', '#6b5a1a'], accent: '#ffd23f', eye: '#ffd23f',
    body: `${stars(rand, 30, 200)}
      <path d="M0 420 L180 230 L330 380 L480 200 L640 360 L820 180 L1000 350 L1140 240 L1280 330 L1280 720 L0 720 Z" fill="#141c0c"/>
      <g fill="#070a04">
        <rect x="430" y="500" width="420" height="80"/><rect x="480" y="430" width="320" height="70"/><rect x="530" y="370" width="220" height="60"/><rect x="580" y="320" width="120" height="50"/>
        <path d="M570 320 L640 260 L710 320 Z"/>
      </g>
      <path d="M610 580 L610 520 Q640 490 670 520 L670 580 Z" fill="#ffd23f" opacity=".75"/>
      <rect x="1040" y="160" width="40" height="440" fill="#bfe6ff" opacity=".18"/>
      ${Array.from({ length: 16 }, (_, i) => `<rect x="${1042 + i * 2.4}" y="${160 + rand() * 30}" width="1.4" height="${380 + rand() * 60}" fill="#e8f7ff" opacity=".35"/>`).join('')}
      ${[[80, 600], [200, 640], [1180, 610], [340, 660], [920, 650]].map(([x, y]) => `<g fill="#030502" transform="translate(${x} ${y})"><rect x="-5" y="-200" width="10" height="200"/>${Array.from({ length: 6 }, (_, i) => `<path d="M0 -200 Q${-70 + i * 28} -${250 - (i % 3) * 20} ${-110 + i * 44} -${170 - (i % 2) * 30}" stroke="#030502" stroke-width="10" fill="none"/>`).join('')}</g>`).join('')}
      <rect x="0" y="590" width="${W}" height="130" fill="#040603"/>`,
  }),

  moon: (rand) => frame({
    seed: 'moon', sky: ['#000003', '#05040f', '#120a24'], accent: '#a46bff', eye: '#b98cff', fogColor: '#b9a8d9', fogY: 640,
    body: `${stars(rand, 220, 560)}
      <circle cx="930" cy="200" r="160" fill="#3fa3ff" opacity=".12"/>
      <circle cx="930" cy="200" r="120" fill="#1d5fb8"/>
      <path d="M850 130 Q900 110 930 150 Q900 190 940 230 Q890 270 860 230 Q830 180 850 130 Z M960 110 Q1010 120 1030 170 Q1000 160 980 190 Q960 150 960 110 Z" fill="#2f9e5a"/>
      <circle cx="930" cy="200" r="120" fill="none" stroke="#9fd2ff" stroke-width="4" opacity=".5"/>
      <path d="M0 520 Q320 470 640 510 T1280 500 L1280 720 L0 720 Z" fill="#3a3448"/>
      <path d="M0 580 Q300 540 700 575 T1280 560 L1280 720 L0 720 Z" fill="#262131"/>
      ${[[200, 600, 60], [540, 640, 40], [880, 610, 80], [1120, 660, 46]].map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r / 4}" fill="#16131f"/><ellipse cx="${x}" cy="${y - 3}" rx="${r}" ry="${r / 4}" fill="none" stroke="#4a4360"/>`).join('')}
      <g fill="#0b0912"><path d="M300 520 Q380 420 460 520 Z"/><rect x="460" y="480" width="160" height="40"/><path d="M620 520 Q680 450 740 520 Z"/><rect x="376" y="360" width="6" height="90"/><circle cx="379" cy="356" r="10"/></g>
      ${windows(rand, 470, 490, 7, 1, 12, 8, 10, 0, '#c9a8ff', 0.7)}`,
  }),

  'nacht-der-untoten': (rand) => frame({
    seed: 'nacht', sky: ['#05060a', '#151a24', '#2a3140'], accent: '#c9d6ff', eye: '#ff2b2b',
    body: `${stars(rand, 80, 300)}${orb(260, 150, 70, '#e8ecf2', '#cfd8ff')}
      ${hills(rand, 540, 50, '#0e1118')}
      <g fill="#07080b">
        <path d="M430 590 L430 360 L560 280 L700 340 L760 300 L860 360 L860 590 Z"/>
        <path d="M560 280 L600 250 L612 300 Z"/>
        <path d="M940 590 L1000 470 L1220 430 L1240 450 L1040 500 L1000 590 Z"/>
        <path d="M1140 440 L1180 330 L1210 330 L1200 440 Z"/>
      </g>
      ${windows(rand, 470, 400, 5, 2, 30, 40, 50, 40, '#ffb35c', 0.3)}
      ${Array.from({ length: 9 }, (_, i) => `<rect x="${60 + i * 130}" y="560" width="6" height="70" fill="#07080b"/>`).join('')}
      <path d="M60 575 ${Array.from({ length: 40 }, (_, i) => `L${60 + i * 26} ${575 + (i % 2 ? 8 : -6)}`).join(' ')}" stroke="#07080b" stroke-width="3" fill="none"/>
      <path d="M60 600 ${Array.from({ length: 40 }, (_, i) => `L${60 + i * 26} ${600 + (i % 2 ? -7 : 6)}`).join(' ')}" stroke="#07080b" stroke-width="3" fill="none"/>
      <rect x="0" y="610" width="${W}" height="110" fill="#05060a"/>`,
  }),

  verruckt: (rand) => frame({
    seed: 'ver', sky: ['#07020a', '#26091f', '#3e0f22'], accent: '#ff3b3b',
    body: `<path d="M760 0 L730 120 L780 130 L720 280 L800 150 L750 140 L800 0 Z" fill="#f2e9ff" opacity=".85"/>
      <path d="M760 0 L730 120 L780 130 L720 280" stroke="#e0c8ff" stroke-width="18" opacity=".15" fill="none"/>
      ${hills(rand, 520, 30, '#120610')}
      <g fill="#080306">
        <path d="M150 600 L150 320 L330 280 L330 240 L380 220 L430 240 L430 280 L850 280 L850 240 L900 220 L950 240 L950 280 L1130 320 L1130 600 Z"/>
        <path d="M330 240 L380 180 L430 240 Z M850 240 L900 180 L950 240 Z"/>
      </g>
      ${windows(rand, 180, 340, 22, 4, 24, 34, 18, 26, '#ff6b4a', 0.22)}
      <g stroke="#080306" stroke-width="6">${Array.from({ length: 24 }, (_, i) => `<line x1="${400 + i * 20}" y1="600" x2="${400 + i * 20}" y2="${500 - (i % 2) * 10}"/>`).join('')}</g>
      <rect x="0" y="600" width="${W}" height="120" fill="#060205"/>`,
  }),

  'shi-no-numa': (rand) => frame({
    seed: 'snn', sky: ['#020503', '#0b1a10', '#1d3a20'], accent: '#9cff6b', eye: '#ffcc33', fogColor: '#c9f2c0',
    body: `${orb(1000, 140, 40, '#e9f5d0', '#c9f2c0')}
      ${hills(rand, 470, 60, '#0b1409')}
      <rect x="0" y="520" width="${W}" height="200" fill="#071009"/>
      <rect x="0" y="520" width="${W}" height="200" fill="#9cff6b" opacity=".04"/>
      ${[[180, 360, 220], [560, 330, 260], [960, 370, 200]].map(([x, y, w]) => `
        <g fill="#040904"><path d="M${x - 20} ${y} L${x + w / 2} ${y - 70} L${x + w + 20} ${y} Z"/><rect x="${x}" y="${y}" width="${w}" height="90"/>
          ${[0.1, 0.4, 0.7, 0.95].map((f) => `<rect x="${x + w * f - 5}" y="${y + 90}" width="10" height="80"/>`).join('')}</g>
        <rect x="${x + w * 0.4}" y="${y + 25}" width="${w * 0.2}" height="40" fill="#ffcf6b" opacity=".7"/>
        <rect x="${x + w * 0.4}" y="${540 + (y - 330) / 3}" width="${w * 0.2}" height="30" fill="#ffcf6b" opacity=".18"/>`).join('')}
      <path d="M0 260 L120 270 M1180 230 L1280 220" stroke="#030603" stroke-width="10"/>
      <g stroke="#030603" stroke-width="12" fill="none"><path d="M70 720 L80 400 L40 300 M80 420 L140 330"/><path d="M1200 720 L1190 380 L1240 290 M1190 430 L1130 350"/></g>
      ${Array.from({ length: 40 }, () => `<circle cx="${r1(rand() * W)}" cy="${r1(300 + rand() * 300)}" r="2.4" fill="#d6ff6b" opacity="${r1(0.4 + rand() * 0.6)}"/>`).join('')}`,
  }),

  'der-riese': (rand) => frame({
    seed: 'dr', sky: ['#0a0603', '#2b1606', '#6b3a0e'], accent: '#ffb347', eye: '#ff2b2b',
    body: `${[[300, 120], [420, 90], [860, 110]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="120" ry="40" fill="#2a1a10" opacity=".7" filter="url(#soft)"/>`).join('')}
      ${hills(rand, 520, 30, '#140b05')}
      <g fill="#080503">
        <rect x="160" y="300" width="960" height="300"/>
        ${[260, 380, 900].map((x) => `<rect x="${x}" y="130" width="46" height="180"/>`).join('')}
        <path d="M160 300 L260 240 L360 300 L460 240 L560 300 L660 240 L760 300 L860 240 L960 300 L1060 240 L1120 280 L1120 300 Z"/>
        <rect x="1000" y="160" width="10" height="150"/><rect x="940" y="160" width="160" height="10"/><rect x="1080" y="170" width="4" height="70"/>
      </g>
      ${windows(rand, 200, 340, 20, 3, 30, 40, 16, 30, '#ffb347', 0.3)}
      <ellipse cx="640" cy="600" rx="150" ry="30" fill="#3fa3ff" opacity=".5"/>
      ${Array.from({ length: 6 }, (_, i) => {
        let d = `M${560 + i * 32} 600`;
        for (let k = 1; k < 8; k++) d += ` L${r1(560 + i * 32 + (rand() - 0.5) * 50)} ${600 - k * 34}`;
        return `<path d="${d}" stroke="#bfe6ff" stroke-width="3" fill="none" opacity=".85"/>`;
      }).join('')}
      <circle cx="640" cy="420" r="60" fill="#3fa3ff" opacity=".18" filter="url(#soft)"/>
      <rect x="0" y="600" width="${W}" height="120" fill="#070402"/>`,
  }),

  tranzit: (rand) => frame({
    seed: 'tz', sky: ['#0b0c0e', '#2a2e33', '#4a4f55'], accent: '#ffe08a', eye: '#ff2b2b', fogColor: '#e6e9ee', fogY: 520,
    body: `${hills(rand, 470, 40, '#1b1e22')}
      <path d="M560 440 L720 440 L1180 720 L100 720 Z" fill="#141517"/>
      ${Array.from({ length: 7 }, (_, i) => { const t = i / 7; const y = 450 + t * t * 260; const w = 4 + t * 22; return `<rect x="${640 - w / 2}" y="${y}" width="${w}" height="${6 + t * 20}" fill="#d8c47a" opacity=".7"/>`; }).join('')}
      ${[[230, 300, 1], [420, 380, 0.6], [1050, 300, 1], [860, 380, 0.6]].map(([x, y, s]) => `<g fill="#0b0c0e"><rect x="${x}" y="${y}" width="${8 * s}" height="${430 * s}"/><rect x="${x - 40 * s}" y="${y + 10 * s}" width="${88 * s}" height="${6 * s}"/></g>`).join('')}
      <path d="M234 312 Q330 340 424 386 M1054 312 Q960 340 864 386" stroke="#0b0c0e" stroke-width="2" fill="none"/>
      <g transform="translate(470 420)">
        <path d="M0 140 L0 40 Q0 20 20 20 L320 20 Q340 20 340 40 L340 140 Z" fill="#0c0d0f"/>
        <rect x="20" y="40" width="300" height="46" fill="#1f2a33"/>
        <rect x="140" y="40" width="60" height="46" fill="#ffe08a" opacity=".25"/>
        <circle cx="60" cy="140" r="22" fill="#050505"/><circle cx="280" cy="140" r="22" fill="#050505"/>
        <circle cx="30" cy="112" r="12" fill="#fff6c9"/><circle cx="310" cy="112" r="12" fill="#fff6c9"/>
      </g>
      <path d="M500 532 L-200 720 L300 720 Z M780 532 L1480 720 L980 720 Z" fill="#fff6c9" opacity=".12"/>
      ${Array.from({ length: 6 }, () => { const x = r1(rand() * W); const y = r1(380 + rand() * 120); return `<circle cx="${x}" cy="${y}" r="2.5" fill="#ff2b2b"/><circle cx="${x + 9}" cy="${y}" r="2.5" fill="#ff2b2b"/>`; }).join('')}`,
  }),

  'bus-depot': (rand) => frame({
    seed: 'bd', sky: ['#090a0c', '#22262b', '#3b4148'], accent: '#ffcf6b', eye: '#ff2b2b', fogColor: '#e6e9ee',
    body: `${hills(rand, 480, 30, '#16181b')}
      <g fill="#08090a">
        <rect x="200" y="330" width="760" height="270"/><path d="M180 330 L580 260 L980 330 Z"/>
        <rect x="380" y="220" width="300" height="60"/><rect x="420" y="280" width="10" height="40"/><rect x="630" y="280" width="10" height="40"/>
        <rect x="1060" y="250" width="10" height="350"/><path d="M1030 250 L1100 250 L1090 266 L1040 266 Z"/>
      </g>
      <text x="530" y="262" text-anchor="middle" font-family="Arial Narrow, Arial, sans-serif" font-weight="700" font-size="40" letter-spacing="6" fill="#ffcf6b" opacity=".85">BUS DEPOT</text>
      ${windows(rand, 240, 380, 10, 2, 50, 50, 24, 30, '#ffcf6b', 0.35)}
      <path d="M1065 266 L960 600 L1170 600 Z" fill="#fff1c1" opacity=".12"/>
      <g transform="translate(720 470)"><path d="M0 120 L0 30 Q0 10 20 10 L380 10 Q400 10 400 30 L400 120 Z" fill="#0d0e10"/><rect x="20" y="30" width="360" height="40" fill="#2a333b"/><circle cx="70" cy="120" r="22" fill="#040404"/><circle cx="330" cy="120" r="22" fill="#040404"/></g>
      <rect x="0" y="600" width="${W}" height="120" fill="#0b0c0e"/>`,
  }),

  town: (rand) => frame({
    seed: 'town', sky: ['#0a0506', '#2a0f0c', '#552114'], accent: '#ff6b2b', eye: '#ffcc33',
    body: `${stars(rand, 30, 200)}
      <g fill="#090405">
        ${[[60, 300, 200], [270, 250, 170], [450, 330, 140], [820, 300, 150], [980, 240, 200], [1190, 320, 120]].map(([x, y, w]) => `<rect x="${x}" y="${y}" width="${w}" height="${600 - y}"/><rect x="${x - 6}" y="${y - 10}" width="${w + 12}" height="14"/>`).join('')}
        <rect x="620" y="130" width="70" height="80" rx="30"/><path d="M630 210 L610 380 M680 210 L700 380 M655 210 L655 380" stroke="#090405" stroke-width="7"/>
      </g>
      ${windows(rand, 80, 320, 6, 5, 18, 26, 14, 20, '#ffb35c', 0.3)}
      ${windows(rand, 1000, 260, 6, 6, 18, 26, 14, 20, '#ffb35c', 0.3)}
      <rect x="0" y="600" width="${W}" height="120" fill="#0c0606"/>
      <ellipse cx="640" cy="640" rx="260" ry="50" fill="#ff5a1f"/>
      <ellipse cx="640" cy="640" rx="200" ry="34" fill="#ffb347"/>
      <ellipse cx="640" cy="640" rx="110" ry="18" fill="#fff1a8"/>
      <ellipse cx="640" cy="600" rx="400" ry="160" fill="#ff5a1f" opacity=".18" filter="url(#blur)"/>`,
  }),

  farm: (rand) => frame({
    seed: 'farm', sky: ['#05070b', '#141e2b', '#3a3a3a'], accent: '#ffcf6b', eye: '#ff2b2b',
    body: `${stars(rand, 70, 280)}${orb(1080, 120, 38, '#f2ecd8', '#fff6d0')}
      ${hills(rand, 500, 40, '#0f1216')}
      <g fill="#07080a">
        <path d="M260 580 L260 380 L320 300 L460 300 L520 380 L520 580 Z"/>
        <path d="M700 580 L700 420 L820 340 L940 420 L940 580 Z"/><rect x="860" y="350" width="26" height="60"/>
        <rect x="1080" y="300" width="8" height="280"/><rect x="1068" y="300" width="32" height="8"/>
        ${[0, 90, 180, 270].map((a) => `<rect x="1082" y="230" width="6" height="70" transform="rotate(${a + 20} 1084 300)"/>`).join('')}
      </g>
      <path d="M350 580 L350 460 L430 460 L430 580 Z" fill="#ffcf6b" opacity=".18"/>
      ${windows(rand, 730, 450, 3, 2, 34, 34, 34, 26, '#ffcf6b', 0.5)}
      <rect x="0" y="580" width="${W}" height="140" fill="#0a0b08"/>
      ${Array.from({ length: 60 }, (_, i) => `<path d="M${i * 22} 720 L${i * 22 + 4} ${590 + rand() * 30} L${i * 22 + 8} 720 Z" fill="#14160e"/>`).join('')}`,
  }),

  'nuketown-zombies': (rand) => frame({
    seed: 'nuke', sky: ['#1a0a05', '#6b2a0a', '#e0781e'], accent: '#ffd23f', eye: '#ff2b2b', fogColor: '#ffd9a3',
    body: `<ellipse cx="900" cy="170" rx="190" ry="90" fill="#ffb347"/><ellipse cx="900" cy="160" rx="150" ry="62" fill="#ffd57a"/>
      <path d="M860 230 Q850 400 820 480 L980 480 Q950 400 940 230 Z" fill="#ff9f47"/>
      <ellipse cx="900" cy="300" rx="110" ry="22" fill="#ffb347" opacity=".8"/>
      <circle cx="900" cy="200" r="320" fill="#ffd23f" opacity=".12"/>
      ${hills(rand, 500, 20, '#2a1206')}
      <g fill="#0d0603">
        <path d="M120 600 L120 420 L240 350 L420 350 L470 420 L470 600 Z"/><rect x="380" y="320" width="26" height="50"/>
        <path d="M780 600 L780 430 L900 370 L1120 370 L1170 430 L1170 600 Z"/>
        ${Array.from({ length: 24 }, (_, i) => `<rect x="${500 + i * 11}" y="560" width="6" height="40"/>`).join('')}<rect x="500" y="572" width="264" height="5"/>
        <path d="M650 600 L650 520 L660 500 L670 520 L670 600 Z"/><circle cx="660" cy="492" r="9"/>
      </g>
      ${windows(rand, 160, 450, 4, 2, 40, 30, 36, 30, '#ffe08a', 0.4)}
      ${windows(rand, 820, 460, 5, 2, 40, 30, 36, 30, '#ffe08a', 0.4)}
      <rect x="0" y="600" width="${W}" height="120" fill="#120804"/>`,
  }),

  'die-rise': (rand) => frame({
    seed: 'dr2', sky: ['#0d0303', '#3d0a08', '#7a1d10'], accent: '#ff5a3c', eye: '#ffcc33', fogColor: '#ffb8a8',
    body: `${[[120, 160, 180, -6], [360, 60, 220, 9], [700, 100, 200, -12], [980, 40, 230, 5]].map(([x, y, w, a]) => `
        <g transform="rotate(${a} ${x + w / 2} 720)"><rect x="${x}" y="${y}" width="${w}" height="${740 - y}" fill="#0a0303"/>
        ${windows(rand, x + 16, y + 30, Math.floor((w - 20) / 22), Math.floor((680 - y) / 30), 12, 16, 10, 14, '#ff9a6b', 0.18)}</g>`).join('')}
      <g fill="#0a0303" transform="rotate(9 470 720)"><path d="M380 60 L470 -10 L560 60 Z"/><path d="M400 30 L370 50 L400 45 Z"/></g>
      <rect x="530" y="140" width="10" height="580" fill="#ffcc33" opacity=".35" transform="rotate(9 470 720)"/>
      <rect x="530" y="300" width="30" height="40" fill="#ffcc33" opacity=".8" transform="rotate(9 470 720)"/>`,
  }),

  'mob-of-the-dead': (rand) => frame({
    seed: 'motd', sky: ['#02040a', '#0b1530', '#3a0d1a'], accent: '#ff3b3b', eye: '#6bd6ff', fogColor: '#ffd6d6',
    body: `${stars(rand, 70, 300)}
      <g fill="#0a0a14" opacity=".9">
        <rect x="70" y="250" width="16" height="250"/><rect x="330" y="250" width="16" height="250"/>
        <path d="M0 380 Q78 250 86 250 Q210 420 338 250 Q346 250 420 380" stroke="#c1121f" stroke-width="4" fill="none" opacity=".75"/>
        <rect x="0" y="400" width="430" height="8" fill="#c1121f" opacity=".6"/>
      </g>
      <rect x="0" y="500" width="${W}" height="220" fill="#050812"/>
      ${Array.from({ length: 30 }, () => `<rect x="${r1(rand() * W)}" y="${r1(510 + rand() * 200)}" width="${r1(30 + rand() * 80)}" height="2" fill="#6b8cff" opacity=".2"/>`).join('')}
      <path d="M440 520 L520 430 L620 400 L1000 410 L1100 450 L1180 520 Z" fill="#06070c"/>
      <g fill="#04050a">
        <rect x="600" y="300" width="380" height="110"/>${Array.from({ length: 18 }, (_, i) => `<rect x="${614 + i * 20}" y="290" width="12" height="12"/>`).join('')}
        <rect x="1010" y="230" width="26" height="190"/><rect x="1000" y="216" width="46" height="20"/>
      </g>
      ${windows(rand, 615, 320, 16, 3, 12, 18, 10, 12, '#ffd6a8', 0.28)}
      ${orb(1023, 222, 9, '#fff6c9')}
      <path d="M1023 222 L1280 150 L1280 300 Z" fill="#fff6c9" opacity=".08"/>
      <g fill="#04050a" transform="translate(240 150) rotate(-8)"><rect x="0" y="0" width="140" height="18" rx="9"/><rect x="40" y="-30" width="20" height="78" rx="4"/><path d="M130 0 L160 -24 L160 18 Z"/></g>`,
  }),

  buried: (rand) => frame({
    seed: 'bur', sky: ['#050302', '#1a0f07', '#3d2410'], accent: '#ffae42', eye: '#ffae42', fogColor: '#e6c9a8',
    body: `<path d="M0 0 L${W} 0 L${W} 120 ${Array.from({ length: 26 }, (_, i) => `L${W - i * 52} ${110 + (i % 2 ? 60 + rand() * 60 : rand() * 20)}`).join(' ')} L0 120 Z" fill="#080402"/>
      <path d="M0 0 L${W} 0 L${W} 60 L0 60 Z" fill="#050201"/>
      <g fill="#0a0503">
        ${[[90, 330, 200], [310, 280, 180], [510, 350, 150], [760, 300, 200], [980, 320, 190]].map(([x, y, w]) => `<rect x="${x}" y="${y}" width="${w}" height="${590 - y}"/><rect x="${x + 20}" y="${y - 50}" width="${w - 40}" height="60"/><rect x="${x - 10}" y="${y + 90}" width="${w + 20}" height="10"/>`).join('')}
      </g>
      ${windows(rand, 330, 320, 4, 3, 26, 30, 16, 40, '#ffae42', 0.45)}
      ${windows(rand, 790, 340, 4, 3, 26, 30, 18, 40, '#ffae42', 0.45)}
      <path d="M400 230 Q600 300 820 210" stroke="#0a0503" stroke-width="4" fill="none"/>
      ${[[200, 220], [520, 270], [700, 260], [1080, 230]].map(([x, y]) => `<line x1="${x}" y1="100" x2="${x}" y2="${y}" stroke="#0a0503" stroke-width="2"/>${orb(x, y + 10, 8, '#ffd27a', '#ffae42')}`).join('')}
      <rect x="0" y="590" width="${W}" height="130" fill="#0b0603"/>
      ${Array.from({ length: 8 }, (_, i) => `<rect x="${i * 170}" y="${612 + (i % 2) * 6}" width="150" height="6" fill="#1c1006"/>`).join('')}`,
  }),

  origins: (rand) => frame({
    seed: 'or', sky: ['#0a0603', '#3b2410', '#a0591a'], accent: '#ffb347', eye: '#ff2b2b', fogColor: '#e8c9a0',
    body: `<circle cx="640" cy="320" r="260" fill="#ffcf6b" opacity=".12"/>
      <g fill="#0b0705" transform="translate(470 40)">
        <rect x="70" y="40" width="200" height="190" rx="14"/>
        <rect x="120" y="0" width="100" height="50" rx="8"/>
        <circle cx="145" cy="22" r="8" fill="#ffb347"/><circle cx="195" cy="22" r="8" fill="#ffb347"/>
        <rect x="10" y="60" width="60" height="150" rx="14" transform="rotate(10 40 60)"/>
        <rect x="270" y="60" width="60" height="150" rx="14" transform="rotate(-10 300 60)"/>
        <path d="M90 230 L60 560 L130 560 L160 230 Z"/><path d="M180 230 L250 560 L320 560 L250 230 Z"/>
        <rect x="40" y="550" width="110" height="26" rx="6"/><rect x="230" y="550" width="110" height="26" rx="6"/>
      </g>
      ${hills(rand, 560, 40, '#140b05')}
      <g fill="#080503">
        <path d="M160 600 L190 380 L220 600 Z"/><path d="M150 450 L230 450 M160 520 L220 520" stroke="#080503" stroke-width="6"/>
        <path d="M1040 600 L1070 400 L1100 600 Z"/>
      </g>
      ${['#ff6b2b', '#6bd6ff', '#c9ff6b', '#e9e0ff'].map((c, i) => `${orb(330 + i * 200, 650, 7, c)}<rect x="${328 + i * 200}" y="590" width="4" height="60" fill="#120a05"/>`).join('')}
      <rect x="0" y="600" width="${W}" height="120" fill="#120a05"/>
      <path d="M0 620 Q320 600 640 625 T1280 615" stroke="#2a1a0d" stroke-width="14" fill="none"/>
      <path d="M0 640 ${Array.from({ length: 50 }, (_, i) => `L${i * 26} ${640 + (i % 2 ? 9 : -9)}`).join(' ')}" stroke="#050302" stroke-width="3" fill="none"/>`,
  }),
};

fs.mkdirSync(OUT, { recursive: true });
for (const [id, scene] of Object.entries(scenes)) {
  const svg = scene(rng(id)).replace(/\n\s+/g, '\n');
  fs.writeFileSync(path.join(OUT, `${id}.svg`), svg);
}
console.log(`Wrote ${Object.keys(scenes).length} map banners to ${path.relative(process.cwd(), OUT)}`);
