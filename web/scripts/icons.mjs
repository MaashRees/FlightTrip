// Génère les icônes de l'application : npm run icons
import { writeFileSync } from 'node:fs';
import sharp from 'sharp';

const plane =
  'M0-46c5 0 8 7 8 16v18l38 24v10L8 11v20l12 9v8L0 43l-20 5v-8l12-9V11l-38 11V12L-8-12v-18c0-9 3-16 8-16z';
const icon = (radius, scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${radius}" fill="#142747"/>
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <circle cx="256" cy="256" r="176" fill="#c9dfe8"/>
    <path d="M118 366A176 176 0 0 1 176 99c40 12 66 40 58 74s-50 34-58 70 34 48 22 84-46 42-80 39zM300 86c74 18 122 78 130 146-28 14-62 6-80-20s-10-46-30-66-34-38-20-60zM330 300c30-8 60 4 72 26-16 38-44 68-76 86-20-20-26-40-20-62s6-42 24-50z" fill="#dfe9c6"/>
    <path d="M104 344C150 210 290 150 408 178" fill="none" stroke="#b0187c" stroke-width="20" stroke-linecap="round" stroke-dasharray="2 34"/>
    <g transform="translate(296 200) rotate(66) scale(1.75)"><path d="${plane}" fill="#b0187c" stroke="#fff" stroke-width="7" paint-order="stroke"/></g>
  </g></svg>`;

writeFileSync('public/favicon.svg', icon(112, 1.18));
const png = (svg, size, file) => sharp(Buffer.from(svg)).resize(size, size).png().toFile(`public/${file}`);
await png(icon(112, 1.18), 192, 'icon-192.png');
await png(icon(112, 1.18), 512, 'icon-512.png');
await png(icon(0, 0.95), 512, 'icon-maskable-512.png');
await png(icon(0, 1.1), 180, 'apple-touch-icon.png');
