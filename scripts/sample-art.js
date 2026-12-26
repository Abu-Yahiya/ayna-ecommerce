// Generates original SVG illustrations for the sample catalogue.
// Every object stands on the same baseline (y = 700) so product rows line up.
const BASE = 700;

const shadow = (w = 260) => `<ellipse cx="400" cy="${BASE + 6}" rx="${w / 2}" ry="16" fill="#000" opacity=".10"/>`;
const shine = (x, y, w, h, r = 8) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="#fff" opacity=".28"/>`;

function grad(id, a, b, dir = 'v') {
  const [x2, y2] = dir === 'v' ? [0, 1] : [1, 0];
  return `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
}

const shapes = {
  // Perfumes
  flacon: (c) => `
    <defs>${grad('g', c.light, c.dark)}${grad('cap', c.cap, c.capDark)}</defs>
    ${shadow(300)}
    <rect x="345" y="250" width="110" height="40" rx="6" fill="#d9d3c8"/>
    <rect x="320" y="150" width="160" height="110" rx="14" fill="url(#cap)"/>
    <rect x="250" y="285" width="300" height="415" rx="46" fill="url(#g)"/>
    <rect x="270" y="305" width="260" height="375" rx="34" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="3"/>
    ${shine(285, 320, 26, 300, 13)}
    <rect x="330" y="460" width="140" height="70" rx="6" fill="#fff" opacity=".82"/>
    <rect x="352" y="482" width="96" height="8" rx="4" fill="${c.dark}" opacity=".7"/>
    <rect x="368" y="500" width="64" height="6" rx="3" fill="${c.dark}" opacity=".45"/>`,
  round: (c) => `
    <defs><radialGradient id="g" cx=".38" cy=".35" r=".75"><stop offset="0" stop-color="${c.light}"/><stop offset="1" stop-color="${c.dark}"/></radialGradient>${grad('cap', c.cap, c.capDark)}</defs>
    ${shadow(320)}
    <rect x="365" y="300" width="70" height="40" rx="6" fill="#d9d3c8"/>
    <rect x="340" y="120" width="120" height="190" rx="60" fill="url(#cap)"/>
    <circle cx="400" cy="530" r="172" fill="url(#g)"/>
    <ellipse cx="335" cy="460" rx="34" ry="70" fill="#fff" opacity=".25" transform="rotate(25 335 460)"/>
    <rect x="340" y="545" width="120" height="44" rx="6" fill="#fff" opacity=".8"/>`,
  slim: (c) => `
    <defs>${grad('g', c.light, c.dark, 'h')}${grad('cap', c.cap, c.capDark)}</defs>
    ${shadow(220)}
    <rect x="360" y="190" width="80" height="30" rx="4" fill="#d9d3c8"/>
    <rect x="345" y="70" width="110" height="130" rx="8" fill="url(#cap)"/>
    <rect x="300" y="215" width="200" height="485" rx="22" fill="url(#g)"/>
    ${shine(318, 240, 18, 420, 9)}
    <rect x="335" y="420" width="130" height="120" rx="4" fill="#fff" opacity=".85"/>
    <rect x="355" y="450" width="90" height="10" rx="5" fill="${c.dark}" opacity=".75"/>
    <rect x="370" y="472" width="60" height="6" rx="3" fill="${c.dark}" opacity=".45"/>`,
  attar: (c) => `
    <defs>${grad('g', c.light, c.dark)}${grad('cap', c.cap, c.capDark)}</defs>
    ${shadow(200)}
    <path d="M400 110 C 430 170 440 230 440 330 L360 330 C 360 230 370 170 400 110 Z" fill="url(#cap)"/>
    <rect x="370" y="325" width="60" height="40" rx="4" fill="#d9d3c8"/>
    <path d="M330 365 H470 L500 430 V660 Q500 700 460 700 H340 Q300 700 300 660 V430 Z" fill="url(#g)"/>
    ${shine(318, 440, 16, 220, 8)}
    <rect x="340" y="520" width="120" height="56" rx="4" fill="#fff" opacity=".8"/>`,
  // Cosmetics
  lipstick: (c) => `
    <defs>${grad('g', c.cap, c.capDark, 'h')}${grad('l', c.light, c.dark, 'h')}</defs>
    ${shadow(220)}
    <path d="M345 330 L345 210 Q345 170 400 150 L455 175 L455 330 Z" fill="url(#l)"/>
    <rect x="335" y="320" width="130" height="60" rx="6" fill="#d8c7a3"/>
    <rect x="320" y="375" width="160" height="325" rx="14" fill="url(#g)"/>
    ${shine(338, 395, 16, 285, 8)}`,
  jar: (c) => `
    <defs>${grad('g', c.light, c.dark)}${grad('cap', c.cap, c.capDark)}</defs>
    ${shadow(380)}
    <rect x="220" y="430" width="360" height="270" rx="40" fill="url(#g)"/>
    <rect x="205" y="360" width="390" height="100" rx="22" fill="url(#cap)"/>
    ${shine(240, 480, 22, 180, 11)}
    <rect x="300" y="545" width="200" height="70" rx="8" fill="#fff" opacity=".8"/>
    <rect x="330" y="568" width="140" height="8" rx="4" fill="${c.dark}" opacity=".6"/>`,
  dropper: (c) => `
    <defs>${grad('g', c.light, c.dark)}${grad('cap', c.cap, c.capDark)}</defs>
    ${shadow(240)}
    <rect x="370" y="140" width="60" height="110" rx="30" fill="#2b2622"/>
    <rect x="345" y="240" width="110" height="80" rx="8" fill="url(#cap)"/>
    <path d="M330 320 H470 Q520 330 520 390 V660 Q520 700 480 700 H320 Q280 700 280 660 V390 Q280 330 330 320 Z" fill="url(#g)"/>
    ${shine(300, 380, 18, 270, 9)}
    <rect x="320" y="470" width="160" height="110" rx="6" fill="#fff" opacity=".82"/>
    <rect x="345" y="500" width="110" height="9" rx="4" fill="${c.dark}" opacity=".65"/>
    <rect x="360" y="520" width="80" height="6" rx="3" fill="${c.dark}" opacity=".4"/>`,
  tube: (c) => `
    <defs>${grad('g', c.light, c.dark, 'h')}${grad('cap', c.cap, c.capDark)}</defs>
    ${shadow(260)}
    <path d="M300 120 H500 L480 540 H320 Z" fill="url(#g)"/>
    <rect x="300" y="110" width="200" height="22" rx="3" fill="${c.dark}" opacity=".5"/>
    <rect x="320" y="530" width="160" height="170" rx="18" fill="url(#cap)"/>
    ${shine(325, 150, 16, 360, 8)}
    <rect x="345" y="250" width="110" height="120" rx="6" fill="#fff" opacity=".78"/>`,
  // Electronics
  headphones: (c) => `
    <defs>${grad('g', c.light, c.dark)}${grad('cap', c.cap, c.capDark)}</defs>
    ${shadow(380)}
    <path d="M230 470 V380 Q230 180 400 180 Q570 180 570 380 V470" fill="none" stroke="url(#g)" stroke-width="40" stroke-linecap="round"/>
    <path d="M232 380 Q232 200 400 200" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width="8" stroke-linecap="round"/>
    <rect x="185" y="430" width="120" height="270" rx="56" fill="url(#cap)"/>
    <rect x="495" y="430" width="120" height="270" rx="56" fill="url(#cap)"/>
    <rect x="285" y="470" width="30" height="190" rx="15" fill="${c.dark}"/>
    <rect x="485" y="470" width="30" height="190" rx="15" fill="${c.dark}"/>
    ${shine(205, 460, 14, 200, 7)}`,
  earbuds: (c) => `
    <defs>${grad('g', c.light, c.dark)}${grad('cap', c.cap, c.capDark)}</defs>
    ${shadow(360)}
    <rect x="230" y="420" width="340" height="280" rx="120" fill="url(#g)"/>
    <path d="M232 520 H568" stroke="${c.dark}" stroke-opacity=".5" stroke-width="4"/>
    <circle cx="400" cy="600" r="9" fill="${c.cap}"/>
    ${shine(262, 440, 22, 220, 11)}
    <g transform="translate(330 250)"><rect x="0" y="40" width="34" height="110" rx="17" fill="url(#cap)"/><circle cx="17" cy="40" r="40" fill="url(#cap)"/></g>
    <g transform="translate(450 270)"><rect x="0" y="40" width="34" height="110" rx="17" fill="url(#cap)"/><circle cx="17" cy="40" r="40" fill="url(#cap)"/></g>`,
  watch: (c) => `
    <defs>${grad('g', c.light, c.dark)}${grad('cap', c.cap, c.capDark)}</defs>
    ${shadow(260)}
    <rect x="320" y="90" width="160" height="250" rx="30" fill="url(#cap)"/>
    <rect x="320" y="500" width="160" height="200" rx="30" fill="url(#cap)"/>
    <rect x="270" y="270" width="260" height="300" rx="70" fill="url(#g)"/>
    <rect x="292" y="292" width="216" height="256" rx="54" fill="#121212"/>
    <circle cx="400" cy="420" r="70" fill="none" stroke="${c.light}" stroke-width="10" stroke-dasharray="300 140" stroke-linecap="round"/>
    <rect x="530" y="370" width="18" height="60" rx="8" fill="${c.dark}"/>`,
  powerbank: (c) => `
    <defs>${grad('g', c.light, c.dark, 'h')}</defs>
    ${shadow(300)}
    <rect x="270" y="210" width="260" height="490" rx="34" fill="url(#g)"/>
    ${shine(292, 240, 16, 430, 8)}
    <g fill="${c.cap}">${[0, 1, 2, 3].map((i) => `<circle cx="${355 + i * 30}" cy="270" r="7" opacity="${i < 3 ? 1 : 0.3}"/>`).join('')}</g>
    <rect x="360" y="660" width="80" height="16" rx="8" fill="#111" opacity=".55"/>`,
  speaker: (c) => `
    <defs>${grad('g', c.light, c.dark)}</defs>
    ${shadow(320)}
    <rect x="250" y="250" width="300" height="450" rx="150" fill="url(#g)"/>
    <circle cx="400" cy="420" r="92" fill="${c.dark}"/>
    <circle cx="400" cy="420" r="56" fill="${c.cap}" opacity=".9"/>
    <circle cx="400" cy="600" r="44" fill="${c.dark}"/>
    ${shine(280, 330, 18, 260, 9)}`,
};

export function sampleArt(shape, palette) {
  const body = shapes[shape](palette);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800">
  <rect width="800" height="800" fill="${palette.bg}"/>
  ${body}
</svg>
`;
}
