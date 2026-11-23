// Older recognition responses can describe the two shoes as separate items.
function shoeSide(item) {
  if (!/[鞋靴]/.test(item.label + item.category + item.subcategory)) return;
  const marker = /[（(]?([左右])(?:脚|足|边|侧|只|(?=[鞋靴]))[）)]?的?/;
  const match = marker.exec(item.label);
  if (match) return {side:match[1], label:item.label.replace(marker, '').trim()};
}

function pairShoes(items) {
  const remaining = items.slice();
  const result = [];
  while (remaining.length) {
    const item = remaining.shift();
    const side = shoeSide(item);
    const partnerIndex = side ? remaining.findIndex(other => {
      const partner = shoeSide(other);
      return partner && partner.side !== side.side && partner.label === side.label &&
        !(item.color && other.color && item.color !== other.color) &&
        !(item.subcategory && other.subcategory && item.subcategory !== other.subcategory);
    }) : -1;
    if (partnerIndex < 0) {
      result.push(item);
      continue;
    }
    const [other] = remaining.splice(partnerIndex, 1);
    const pair = {...item, label:side.label || item.subcategory || '鞋子'};
    delete pair.outlines;
    if (item.outlines?.length && other.outlines?.length) {
      const outlines = [...item.outlines, ...other.outlines];
      if (outlines.length <= 6) pair.outlines = outlines;
    }
    result.push(pair);
  }
  return result;
}

module.exports = { pairShoes };
