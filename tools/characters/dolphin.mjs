import { star, flower, gloss, shadow, n } from './common.mjs';

// "云朵鸡" — a pink mascot inspired by D:\dsh\桌宠\1 photos:
// oversized pink round head with a dolphin-like white muzzle, huge maroon eyes,
// blue star cheeks, white cotton puff + red flower + green sprout headwear,
// frilly white tutu, pink flipper arms and pink shoes with little stars.

const PINK_DARK = '#F07FAF';
const PINK = '#FFA8CD';
const PINK_LIGHT = '#FFC7DE';
const WHITE = '#FFF9FB';
const CREAM = '#FFF4F6';
const MAROON = '#7A1740';

function arm(side, angle) {
  const x = side < 0 ? 66 : 126;
  const y = 150;
  const flip = side < 0 ? -1 : 1;
  return `<g transform="rotate(${n(angle * flip)},${x},${y})">
    <path d="M ${x - 5} ${y - 2} C ${x - 14} ${y + 8}, ${x - 12} ${y + 22}, ${x - 2} ${y + 24}
             C ${x + 6} ${y + 24}, ${x + 9} ${y + 12}, ${x + 5} ${y + 1} Z"
          fill="url(#flipper)" stroke="${PINK_DARK}" stroke-width="2.2" stroke-linejoin="round"/>
    <ellipse cx="${x - 2}" cy="${y + 10}" rx="3.6" ry="6.4" fill="#FFFFFF" opacity="0.4"/>
  </g>`;
}

function leg(side, angle) {
  const x = side < 0 ? 84 : 108;
  const y = 176;
  const dir = side < 0 ? -1 : 1;
  return `<g transform="rotate(${n(angle * dir)},${x},${y})">
    <rect x="${x - 7}" y="${y}" width="14" height="10" rx="6" fill="url(#skinLeg)"/>
    <path d="M ${x - 15} 195 C ${x - 15} 187, ${x - 8} 184, ${x} 184 C ${x + 8} 184, ${x + 15} 187, ${x + 15} 195 Z"
          fill="#FF8FBE" stroke="${PINK_DARK}" stroke-width="2"/>
    <rect x="${x - 15}" y="192.6" width="30" height="4" rx="1.8" fill="#FFFFFF" opacity="0.9"/>
    ${star(x + 6, 190, 3, '#FFE27A', 8, 0.95)}
  </g>`;
}

export function dolphinSvg(pose) {
  const p = {
    bob: 0, sx: 1, sy: 1, tilt: 0, nod: 0, armL: 0, armR: 0, legL: 0, legR: 0,
    open: 1, openFar: 1, look: 0, mouth: 0.6, sway: 0, blush: 0.35,
    tear: 0, zzz: 0, sparkle: 0, steam: 0, book: 0, air: 0, ...pose,
  };
  const eyeL = { x: 74, y: 98 }, eyeR = { x: 118, y: 98 };
  const lookX = p.look;

  return `<defs>
    <radialGradient id="headG" cx="42%" cy="28%" r="78%">
      <stop offset="0" stop-color="#FFD3E5"/><stop offset="0.62" stop-color="${PINK}"/><stop offset="1" stop-color="${PINK_DARK}"/>
    </radialGradient>
    <linearGradient id="flipper" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${PINK_LIGHT}"/><stop offset="1" stop-color="#FF93C0"/>
    </linearGradient>
    <linearGradient id="skinLeg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${PINK_LIGHT}"/><stop offset="1" stop-color="#FF9AC6"/>
    </linearGradient>
    <radialGradient id="eyeG" cx="66%" cy="70%" r="72%">
      <stop offset="0" stop-color="#B02452"/><stop offset="0.55" stop-color="${MAROON}"/><stop offset="1" stop-color="#4E0A25"/>
    </radialGradient>
    <linearGradient id="tutuG" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#FFE6EF"/>
    </linearGradient>
    <clipPath id="eyeClipL"><circle cx="${eyeL.x}" cy="${eyeL.y}" r="15"/></clipPath>
    <clipPath id="eyeClipR"><circle cx="${eyeR.x}" cy="${eyeR.y}" r="15"/></clipPath>
  </defs>

  ${shadow(p)}

  <g transform="translate(96,196) scale(${n(p.sx)},${n(p.sy)}) translate(-96,-196)">
    ${arm(-1, p.armL)}
    ${leg(-1, p.legL)}
    ${leg(1, p.legR)}

    <!-- body -->
    <ellipse cx="96" cy="156" rx="27" ry="21" fill="url(#flipper)"/>
    <ellipse cx="96" cy="161" rx="17" ry="13" fill="${CREAM}"/>

    <!-- tutu skirt -->
    <g>
      <path d="M 60 164 C 57 172, 57 178, 62 181
               Q 71 186, 79 181 Q 88 187, 96 181 Q 104 187, 113 181 Q 121 186, 130 181
               C 135 178, 135 172, 132 164 Z"
            fill="url(#tutuG)" stroke="#F0BFD3" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M 70 166 C 68 172, 68 176, 70 179" stroke="#F7D7E3" stroke-width="1.2" fill="none"/>
      <path d="M 96 165 L 96 182" stroke="#F7D7E3" stroke-width="1.2"/>
      <path d="M 122 166 C 124 172, 124 176, 122 179" stroke="#F7D7E3" stroke-width="1.2" fill="none"/>
      <path d="M 88 162 C 92 158, 100 158, 104 162" stroke="#E8557F" stroke-width="2.2" fill="none" stroke-linecap="round"/>
      <circle cx="96" cy="160" r="3.8" fill="#E8557F"/>
    </g>

    ${arm(1, p.armR)}
    <!-- head -->
    <g transform="rotate(${n(p.tilt)},96,146) translate(0,${n(p.nod)})">
      <ellipse cx="96" cy="94" rx="51" ry="50" fill="url(#headG)" stroke="${PINK_DARK}" stroke-width="2.4"/>

      <!-- white muzzle / lower face -->
      <path d="M 64 108 C 66 131, 79 143, 96 143 C 113 143, 126 131, 128 108
               C 122 119, 110 124, 96 124 C 82 124, 70 119, 64 108 Z" fill="${CREAM}"/>
      <ellipse cx="96" cy="127" rx="24" ry="14" fill="${WHITE}"/>
      <ellipse cx="96" cy="122" rx="4" ry="2.6" fill="#E86E96" opacity="0.5"/>
      <path d="M 96 131 Q 96 ${n(131 + 6 * p.mouth)} 89 ${n(131 + 3.4 * p.mouth)}"
            fill="none" stroke="#C24A6C" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M 96 131 Q 96 ${n(131 + 6 * p.mouth)} 103 ${n(131 + 3.4 * p.mouth)}"
            fill="none" stroke="#C24A6C" stroke-width="2.4" stroke-linecap="round"/>

      <!-- eyes -->
      <g transform="translate(${n(lookX)},0)">
        <ellipse cx="${eyeL.x}" cy="${eyeL.y}" rx="14.5" ry="15.5" fill="url(#eyeG)"/>
        <circle cx="${eyeL.x - 4.6}" cy="${eyeL.y - 5.6}" r="4.6" fill="#FFFFFF" opacity="0.95"/>
        <circle cx="${eyeL.x + 4.2}" cy="${eyeL.y + 5.2}" r="2.1" fill="#FFB6CF" opacity="0.9"/>
        <circle cx="${eyeL.x}" cy="${eyeL.y}" r="14.8" fill="none" stroke="#5E0F2E" stroke-width="1.6"/>
        <g clip-path="url(#eyeClipL)">
          <rect x="${eyeL.x - 16}" y="${eyeL.y - 17}" width="32" height="${n(32 * (1 - p.open))}" fill="${PINK}"/>
        </g>
        <ellipse cx="${eyeR.x}" cy="${eyeR.y}" rx="14.5" ry="15.5" fill="url(#eyeG)"/>
        <circle cx="${eyeR.x - 4.6}" cy="${eyeR.y - 5.6}" r="4.6" fill="#FFFFFF" opacity="0.95"/>
        <circle cx="${eyeR.x + 4.2}" cy="${eyeR.y + 5.2}" r="2.1" fill="#FFB6CF" opacity="0.9"/>
        <circle cx="${eyeR.x}" cy="${eyeR.y}" r="14.8" fill="none" stroke="#5E0F2E" stroke-width="1.6"/>
        <g clip-path="url(#eyeClipR)">
          <rect x="${eyeR.x - 16}" y="${eyeR.y - 17}" width="32" height="${n(32 * (1 - p.open))}" fill="${PINK}"/>
        </g>
      </g>
      ${star(50, 114, 6.2, '#4FA8FF', 10, 0.95)}
      ${star(142, 114, 6.2, '#4FA8FF', -8, 0.95)}
      ${star(60, 82, 3, '#7BC4FF', 0, 0.8)}
      ${star(132, 80, 3.2, '#7BC4FF', 0, 0.8)}
      <ellipse cx="58" cy="129" rx="7.5" ry="4.6" fill="#FF7FAE" opacity="${n(p.blush)}"/>
      <ellipse cx="134" cy="129" rx="7.5" ry="4.6" fill="#FF7FAE" opacity="${n(p.blush)}"/>
      ${gloss(70, 62, 20, 10, 0.18)}

      <!-- headwear -->
      <g transform="rotate(${n(p.sway * 4)},96,56)">
        <circle cx="64" cy="54" r="12" fill="#FFFDF8" stroke="#EADCE2" stroke-width="1.2"/>
        <circle cx="54" cy="63" r="9" fill="#FFFDF8" stroke="#EADCE2" stroke-width="1.2"/>
        <circle cx="73" cy="63" r="8.6" fill="#FFFDF8" stroke="#EADCE2" stroke-width="1.2"/>
        <circle cx="60" cy="48" r="7.4" fill="#FFFDF8" stroke="#EADCE2" stroke-width="1.2"/>
        ${flower(84, 42, 10, '#FF5F72', '#FFD34E', -8)}
        <path d="M 110 56 C 112 44, 117 36, 123 31" stroke="#59B98D" stroke-width="4.4" fill="none" stroke-linecap="round"/>
        <path d="M 114 40 C 104 36, 102 26, 109 22 C 117 26, 118 35, 114 40 Z" fill="#7FD1A8" stroke="#59B98D" stroke-width="1.4"/>
        <path d="M 118 38 C 128 33, 134 39, 132 47 C 124 49, 119 45, 118 38 Z" fill="#9FE0BE" stroke="#59B98D" stroke-width="1.4"/>
        <path d="M 123 31 L 126 20" stroke="#E8C56A" stroke-width="1.2"/>
        ${star(127, 17, 4.4, '#FFD34E', 12)}
        <path d="M 99 58 C 103 52, 111 52, 114 58 C 110 63, 103 63, 99 58 Z" fill="#FF8FBE" stroke="${PINK_DARK}" stroke-width="1.2"/>
      </g>
    </g>

    ${p.tear > 0 ? `<g opacity="${n(p.tear)}">
      <path d="M 64 114 C 59 122, 58 127, 62 129 C 66 130, 69 125, 64 114 Z" fill="#7EC8F2"/>
      <path d="M 128 114 C 123 122, 122 127, 126 129 C 130 130, 133 125, 128 114 Z" fill="#7EC8F2"/>
    </g>` : ''}

    ${p.steam > 0 ? `<g opacity="${n(p.steam)}" stroke="#FF7B7B" stroke-width="2.4" fill="none" stroke-linecap="round">
      <path d="M 56 48 C 50 40, 56 36, 52 28"/><path d="M 136 48 C 142 40, 136 36, 140 28"/>
    </g>` : ''}

    ${p.zzz > 0 ? `<g opacity="${n(p.zzz)}" fill="#7C9BD6" font-family="Verdana, sans-serif" font-weight="bold">
      <text x="140" y="66" font-size="15">z</text>
      <text x="152" y="46" font-size="19">z</text>
      <text x="164" y="24" font-size="23">z</text>
    </g>` : ''}

    ${p.sparkle > 0 ? `<g opacity="${n(p.sparkle)}">
      ${star(42, 54, 6, '#FFD34E', 0)}${star(152, 72, 4.5, '#FFD34E', 0)}${star(142, 34, 3.4, '#FFFFFF', 0)}
    </g>` : ''}

    ${p.book > 0 ? `<g transform="translate(96,178) rotate(${n(p.book * -3)})">
      <path d="M -26 0 L 0 -6 L 0 10 L -26 14 Z" fill="#FFF6E3" stroke="#C9A26B" stroke-width="1.4"/>
      <path d="M 26 0 L 0 -6 L 0 10 L 26 14 Z" fill="#FFEFD6" stroke="#C9A26B" stroke-width="1.4"/>
      <path d="M 0 -6 L 0 10" stroke="#C9A26B" stroke-width="1.4"/>
    </g>` : ''}
  </g>`;
}