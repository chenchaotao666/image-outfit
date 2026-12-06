// Coordinates are percentages of the square canvas, in back-to-front order.
function slot(kind, x, y, width, height) {
  return {kind, x, y, width, height};
}
function fitToCanvas(slots) {
  const left = Math.min(...slots.map(s => s.x));
  const top = Math.min(...slots.map(s => s.y));
  const width = Math.max(...slots.map(s => s.x + s.width)) - left;
  const height = Math.max(...slots.map(s => s.y + s.height)) - top;
  const scale = 96 / Math.max(width, height);
  const xInset = (100 - width * scale) / 2;
  const yInset = (100 - height * scale) / 2;
  return slots.map(s => slot(s.kind,
    xInset + (s.x - left) * scale, yInset + (s.y - top) * scale,
    s.width * scale, s.height * scale));
}
const templates = [
  [slot('cell', 7, 7, 41, 42), slot('cell', 7, 51, 41, 42),
    ...[7, 29, 51, 73].flatMap(y => [slot('cell', 50, y, 20, 20), slot('cell', 72, y, 21, 20)])],
  [slot('cell', 7, 7, 56, 56), slot('cell', 65, 7, 28, 27), slot('cell', 65, 36, 28, 27),
    slot('cell', 7, 65, 27, 28), slot('cell', 36, 65, 27, 28), slot('cell', 65, 65, 28, 28)],
  [slot('gown', 23, 7, 54, 85), slot('necklace', 40, 11, 23, 20), slot('purse', 54, 38, 32, 23), slot('heels', 13, 72, 31, 21)],
  [slot('striped', 7, 9, 52, 44), slot('wrapSkirt', 58, 34, 35, 57), slot('purse', 9, 57, 30, 22),
    slot('earrings', 42, 54, 12, 19), slot('boot', 33, 71, 23, 21), slot('watch', 58, 9, 12, 20), slot('glasses', 72, 10, 21, 16), slot('lipstick', 10, 80, 15, 12)],
  [slot('cardigan', 7, 13, 51, 64), slot('pants', 57, 12, 32, 69), slot('tee', 36, 16, 44, 51),
    slot('sneaker', 8, 69, 49, 18), slot('case', 57, 63, 36, 25)],
  [slot('coat', 7, 12, 59, 75), slot('pleats', 43, 53, 49, 35), slot('purse', 34, 29, 31, 24),
    slot('boot', 13, 62, 28, 26), slot('watch', 68, 11, 12, 20), slot('earrings', 81, 19, 11, 23)],
  [slot('coat', 7, 8, 55, 84), slot('pants', 43, 9, 29, 82), slot('cami', 49, 25, 30, 33),
    slot('purse', 22, 60, 37, 32), slot('glasses', 73, 9, 20, 13), slot('earrings', 79, 26, 13, 20),
    slot('lipstick', 82, 48, 11, 15), slot('boot', 65, 70, 27, 22)],
  [slot('dress', 7, 8, 54, 83), slot('watch', 62, 8, 14, 18), slot('earrings', 81, 9, 12, 17),
    slot('hat', 60, 27, 33, 18), slot('purse', 64, 47, 28, 25), slot('heels', 61, 75, 32, 17)],
  [slot('coat', 7, 12, 50, 77), slot('striped', 53, 12, 39, 29), slot('pleats', 55, 41, 34, 28),
    slot('purse', 48, 70, 31, 21), slot('heels', 74, 73, 19, 18)],
  [slot('tee', 7, 11, 50, 43), slot('shorts', 13, 55, 42, 35), slot('watch', 60, 11, 13, 19),
    slot('glasses', 75, 13, 18, 13), slot('case', 62, 34, 31, 27), slot('sneaker', 52, 69, 41, 21)],
  [slot('pants', 8, 9, 32, 80), slot('coat', 53, 10, 39, 78), slot('striped', 30, 10, 40, 30),
    slot('glasses', 40, 48, 17, 11), slot('heels', 37, 72, 25, 18), slot('purse', 67, 67, 26, 23)],
  [slot('pants', 8, 8, 33, 81), slot('cami', 29, 9, 36, 51), slot('cardigan', 48, 9, 45, 57),
    slot('case', 31, 65, 32, 24), slot('sneaker', 57, 73, 36, 17)],
  [slot('cardigan', 10, 18, 45, 61), slot('striped', 54, 19, 39, 27), slot('pleats', 54, 47, 37, 34),
    slot('case', 17, 65, 27, 17), slot('sneaker', 39, 71, 32, 13)],
  [slot('pants', 8, 13, 43, 73), slot('case', 39, 49, 30, 24), slot('tee', 48, 13, 45, 45), slot('sneaker', 52, 71, 40, 16)]
].map(fitToCanvas);

const families = {
  top:['tee','striped','cami'], outer:['coat','cardigan'], bottom:['pants','shorts','pleats','wrapSkirt'],
  dress:['gown','dress'], bag:['purse','case'], shoes:['heels','boot','sneaker'],
  accessory:['necklace','watch','glasses','earrings','lipstick','hat']
};
const garment = ['top','outer','bottom','dress'];
const kinds = [
  [/连衣裙|礼服|连体/, 'dress'], [/半身裙|短裙|长裙|裙装|裙子/, 'pleats'], [/短裤/, 'shorts'], [/裤|下装/, 'pants'],
  [/开衫/, 'cardigan'], [/风衣|大衣|外套|夹克|西装|羽绒|马甲/, 'coat'], [/吊带|背心/, 'cami'],
  [/条纹/, 'striped'], [/上装|上衣|内搭|衫|T恤|卫衣|毛衣|短袖/i, 'tee'], [/靴/, 'boot'], [/高跟/, 'heels'],
  [/鞋/, 'sneaker'], [/公文包/, 'case'], [/包/, 'purse'], [/眼镜|墨镜/, 'glasses'], [/表/, 'watch'],
  [/帽/, 'hat'], [/耳|戒指|胸针/, 'earrings'], [/链|围巾|丝巾|配饰/, 'necklace'], [/妆|口红|香水/, 'lipstick']
];
function kindOf(piece) {
  for (const field of [piece.subcategory, piece.title, piece.category]) {
    const match = field && kinds.find(([pattern]) => pattern.test(field));
    if (match) return match[1];
  }
  return '';
}
function family(kind) {
  return Object.keys(families).find(key => families[key].includes(kind));
}
function affinity(kind, target) {
  if (kind === target) return 4;
  const sourceGroup = family(kind), targetGroup = family(target);
  if (sourceGroup && sourceGroup === targetGroup) return 3;
  if (garment.includes(sourceGroup) && garment.includes(targetGroup)) return 2;
  return 0;
}
function arrangeTemplate(pieces, layout) {
  const slots = templates[layout];
  if (!slots) return pieces;
  const groups = slots.map(() => []);
  const ranked = pieces.map((piece, index) => {
    const kind = kindOf(piece);
    const scores = slots.map(s => affinity(kind, s.kind));
    return {index, kind, scores, best:Math.max(...scores)};
  });
  // Reserve exact matches first. In grids, give garments the larger cells.
  ranked.sort((a,b) => b.best - a.best || Number(garment.includes(family(b.kind))) - Number(garment.includes(family(a.kind))) || a.index - b.index);
  for (const {index, scores, best:bestMatch} of ranked) {
    let chosen = 0, best = -Infinity;
    slots.forEach((s, i) => {
      if (bestMatch && !scores[i]) return;
      // Prefer an unused compatible slot, then divide it among similar pieces.
      const score = scores[i] * 2 - groups[i].length * 3 + s.width * s.height / 10000;
      if (score > best) { best = score; chosen = i; }
    });
    groups[chosen].push(index);
  }
  const result = pieces.slice();
  let z = 0;
  slots.forEach((s, i) => {
    const members = groups[i];
    if (!members.length) return;
    const cols = Math.max(1, Math.min(members.length, Math.round(Math.sqrt(members.length * s.width / s.height))));
    const rows = Math.ceil(members.length / cols);
    members.forEach((index, n) => {
      const row = Math.floor(n / cols), rowCount = Math.min(cols, members.length - row * cols);
      const w = s.width / rowCount, h = s.height / rows;
      result[index] = {...pieces[index], x:s.x + n % cols * w, y:s.y + row * h, size:w, heightRatio:h / w, z:++z};
    });
  });
  return result;
}
function addTemplatePiece(pieces, addition, layout) {
  const next = pieces.concat(addition);
  if (!templates[layout]) return next;
  const previous = arrangeTemplate(pieces, layout);
  const reordered = pieces.some((p, i) => p.z !== previous[i].z);
  const top = Math.max(0, ...pieces.map(p => p.z)) + 1;
  return arrangeTemplate(next, layout).map((placed, i) => {
    const p = pieces[i], expected = previous[i];
    if (!p) return reordered ? {...placed, z:top} : placed;
    const moved = p.x !== expected.x || p.y !== expected.y || p.size !== expected.size;
    const position = moved ? {x:p.x, y:p.y, size:p.size, heightRatio:p.heightRatio || 1} : {};
    return {...placed, ...position, z:reordered ? p.z : placed.z};
  });
}
function gridGuides(layout,pieces) {
  return templates[layout].map((slot,index) => {
    const occupied = pieces.some(piece => {
      const x = piece.x + piece.size / 2;
      const y = piece.y + piece.size * (piece.heightRatio || 1) / 2;
      return x >= slot.x && x <= slot.x + slot.width && y >= slot.y && y <= slot.y + slot.height;
    });
    return {...slot,index,occupied};
  });
}
module.exports = {templates, arrangeTemplate, addTemplatePiece, gridGuides};
