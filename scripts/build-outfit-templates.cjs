// Run with node scripts/build-outfit-templates.cjs after editing the artwork or slots.
const fs = require('node:fs');
const path = require('node:path');
const {templates} = require('../miniprogram/packages/bangda/utils/outfit-templates');

// Each silhouette is followed by its seams and details in local 0–100 coordinates.
const tee = 'M32 3 Q50 21 68 3 L82 9 98 21 86 47 76 43 77 96 Q49 99 23 96 L24 43 14 47 2 21 18 9 Z';
const shirtSeams = 'M32 3 Q48 34 68 3 M18 9 Q24 25 24 43 M82 9 Q76 25 76 43';
const artwork = {
  tee:[tee, shirtSeams, 'M59 39 Q65 43 71 39 L71 52 Q65 57 59 52 Z'],
  striped:[tee, shirtSeams, 'M24 42 H76 M24 49 H76 M24 73 H76 M24 81 H76 M24 91 H76'],
  cami:['M22 2 L30 2 Q30 22 50 25 Q69 22 70 2 L78 2 Q75 22 87 40 L91 96 Q51 101 9 96 L14 40 Q25 25 22 2 Z', 'M30 2 Q32 32 50 34 Q69 32 70 2'],
  pants:['M15 2 L85 2 96 97 56 97 49 34 42 97 4 97 Z', 'M15 8 L85 8 M48 8 L48 23 52 25 M19 8 Q19 19 12 22 M81 8 Q81 18 88 22'],
  shorts:['M12 3 L88 3 98 92 Q75 97 55 94 L49 54 44 94 Q22 96 2 92 Z', 'M13 12 L87 12 M22 12 Q22 29 13 34 M79 12 Q79 27 88 34 M48 13 L48 40 53 35 53 13 M6 85 L44 88 M55 88 L96 85'],
  pleats:['M24 3 Q50 9 75 3 L98 92 Q53 102 2 92 Z', 'M22 12 Q51 18 78 12 M35 17 L25 92 M47 17 L44 94 M62 16 L68 94 M72 17 L85 92'],
  wrapSkirt:['M12 4 Q49 0 87 4 L98 94 Q84 98 75 94 Q60 100 48 94 Q28 100 3 94 Z', 'M12 7 Q48 18 87 7 M62 13 Q48 56 6 80 M83 16 Q78 60 41 89'],
  dress:['M24 3 Q29 1 32 3 Q35 18 50 20 Q66 18 69 3 Q73 1 78 3 Q83 15 68 32 Q68 47 82 65 L98 94 Q90 88 82 94 Q74 100 65 94 Q56 88 47 95 Q39 100 30 94 Q22 88 13 94 L2 97 Q24 66 32 32 Q18 17 24 3 Z', 'M32 31 Q48 34 68 31 M33 37 Q30 61 21 70 M66 43 Q70 60 78 71'],
  gown:['M27 3 Q31 1 34 3 Q38 17 50 16 Q63 17 67 3 Q71 1 75 3 Q78 18 66 29 Q65 45 73 62 Q83 79 94 95 Q80 90 68 95 Q55 100 45 94 Q35 89 23 95 L6 97 Q23 73 31 47 L35 29 Q23 18 27 3 Z', 'M35 28 Q51 31 66 28 M38 43 Q32 67 22 73 M66 58 Q68 74 82 81'],
  coat:['M33 2 L64 2 82 10 98 58 85 63 77 44 87 96 13 96 22 42 13 63 2 59 18 11 Z', 'M34 3 L25 13 44 36 64 2 M32 3 L54 24 M64 3 L75 13 49 41 35 96 M24 40 L75 40 76 45 22 45 Z M19 57 L12 54 M85 58 L94 54'],
  cardigan:['M33 2 Q49 0 66 2 L82 10 98 80 85 84 75 43 81 96 Q63 99 50 94 Q34 99 19 96 L23 43 14 84 2 79 17 11 Z', 'M33 2 L48 41 67 2 M37 3 L51 34 M48 41 L47 94 M53 40 L53 95 M19 86 Q31 89 46 86 M54 86 Q68 89 78 86 M4 73 L14 77 M86 77 L96 73', 'M49 47 L50 47 M49 59 L50 59 M49 71 L50 71 M49 81 L50 81'],
  purse:['M24 35 Q25 4 48 4 Q73 4 75 35 L82 35 Q91 35 92 44 L97 87 Q98 96 88 96 L12 96 Q2 96 4 87 L9 44 Q10 35 19 35 Z', 'M32 34 Q32 12 49 12 Q66 12 67 34 Z M11 43 Q51 53 90 43 M43 47 L57 47 57 56 43 56 Z M9 84 Q6 93 16 93'],
  case:['M31 27 L31 15 Q31 5 40 5 L60 5 Q69 5 69 15 L69 27 93 27 Q97 27 97 33 L97 92 Q97 96 92 96 L8 96 Q3 96 3 92 L3 33 Q3 27 8 27 Z', 'M38 27 L38 16 Q38 12 42 12 L58 12 Q62 12 62 16 L62 27 Z M4 53 L22 53 M31 53 L69 53 M78 53 L96 53 M23 48 L30 48 30 61 23 61 Z M70 48 L77 48 77 61 70 61 Z'],
  sneaker:['M7 31 Q15 13 21 16 Q25 37 37 40 L52 16 Q56 10 61 18 Q69 40 88 54 Q99 62 97 77 L94 86 Q46 97 5 84 Q0 73 7 31 Z', 'M5 70 Q40 83 96 69 M7 78 Q47 90 96 77 M11 30 Q22 56 41 49 L54 29 M47 38 L58 47 M52 32 L63 42 M58 28 L67 37 M69 48 Q66 61 74 69'],
  boot:['M27 4 L73 4 71 42 Q72 57 83 64 Q96 70 95 82 L94 92 9 92 8 76 Q8 69 17 63 Q25 57 27 42 Z', 'M25 4 L75 4 75 14 25 14 Z M10 81 Q52 86 94 81 M32 18 L30 49'],
  heels:['M5 43 Q7 22 17 10 Q22 10 27 23 L56 65 Q67 66 76 43 Q80 38 84 45 L97 69 Q99 79 92 84 Q66 92 53 83 L22 44 18 90 12 90 13 57 Z', 'M23 34 Q47 76 60 77 Q78 79 91 67'],
  watch:['M34 3 L66 3 69 25 Q86 34 84 53 Q82 68 67 76 L64 97 36 97 33 76 Q15 66 16 48 Q16 32 31 25 Z', 'M32 26 Q51 17 68 26 M32 75 Q50 83 68 75 M50 34 L50 52 63 52'],
  glasses:['M4 39 L21 15 Q26 8 35 12 L48 20 M96 39 L81 15 Q76 8 66 12 L54 20 M3 41 L97 41 91 77 Q89 85 77 85 L64 85 Q58 84 54 65 Q49 53 45 65 L40 80 Q38 85 30 85 L15 85 Q8 85 7 77 Z'],
  earrings:['M23 7 Q32 7 32 17 Q32 25 23 26 Q15 25 15 17 Q15 8 23 7 Z M23 29 Q46 55 34 70 Q24 82 13 70 Q1 55 23 29 Z M74 22 Q83 22 83 32 Q83 40 74 41 Q65 40 65 32 Q65 23 74 22 Z M74 44 Q96 69 85 84 Q74 97 63 84 Q52 70 74 44 Z'],
  necklace:['M9 3 Q14 52 50 76 Q84 55 92 3', 'M50 76 Q65 85 53 94 Q50 97 46 93 Q36 86 50 76 Z'],
  hat:['M25 53 Q31 18 44 17 Q50 16 55 21 Q67 12 73 26 L79 53 Q94 56 98 67 Q99 80 50 84 Q2 83 2 69 Q3 58 25 53 Z', 'M25 53 Q49 67 79 53 M27 46 Q51 59 76 46'],
  lipstick:['M9 46 L9 33 26 14 Q30 11 30 16 L30 46 35 46 35 95 5 95 5 46 Z M53 41 Q53 36 59 36 L85 36 Q91 36 91 41 L91 95 53 95 Z', 'M6 55 L34 55 M54 76 L91 76'],
  cell:['M23 30 L33 30 Q34 13 47 16 Q56 6 65 17 Q73 19 74 31 L83 31 Q96 30 95 42 Q95 54 82 54 L79 54 79 85 Q79 90 74 90 L26 90 Q21 90 21 85 L21 54 17 54 Q4 54 5 42 Q5 30 17 30 Z', 'M38 64 L62 64 Q66 66 62 68 L38 68 Q34 66 38 64 Z']
};

// Flatten coordinates so every garment has the same pen weight on the canvas.
function project(outline, box) {
  const parts = outline.match(/[A-Z]|-?[\d.]+/g);
  let command, axis = 0;
  return parts.map(token => {
    if (/^[A-Z]$/.test(token)) { command = token; axis = 0; return token; }
    const vertical = command === 'V' || (command !== 'H' && axis++ % 2 === 1);
    return +(vertical ? box.y + Number(token)*box.height/100 : box.x + Number(token)*box.width/100).toFixed(3);
  }).join(' ');
}
for (const [id, slots] of templates.entries()) {
  const elements = [];
  if (slots[0].kind === 'cell') elements.push('<rect width="100" height="100" rx="4" fill="#f5f5f5"/>');
  for (const s of slots) {
    let box = s;
    if (s.kind === 'cell') {
      elements.push(`<rect x="${s.x}" y="${s.y}" width="${s.width}" height="${s.height}" rx="3" fill="white"/>`);
      const size = Math.min(s.width, s.height)*0.69;
      box = {x:s.x+(s.width-size)/2,y:s.y+(s.height-size)/2,width:size,height:size};
    }
    const weight = s.kind === 'cell' ? 0.39 : 0.64;
    const paths = artwork[s.kind].map((d,i) =>
      `<path fill="${i ? 'none' : 'white'}" d="${project(d,box)}"/>`);
    elements.push(`<g stroke="#ff894e" stroke-width="${weight}" stroke-linejoin="round" stroke-linecap="round">${paths.join('')}</g>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 100 100">\n${elements.join('\n')}\n</svg>\n`;
  fs.writeFileSync(path.join(__dirname, '../miniprogram/packages/bangda/assets', `template-${id}.svg`), svg);
}
