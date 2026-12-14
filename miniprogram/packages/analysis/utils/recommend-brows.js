const eyebrowName = require('../../../shared/eyebrow-type');

function recommendBrows(geometry, rules) {
  const detected = geometry?.provider === 'Face++' ? geometry : null;
  const code = detected?.raw?.features?.eyebrow?.eyebrow_type;
  const brow = code ? eyebrowName(code) : detected?.classifications?.brows;
  const face = detected?.classifications?.face;
  const matched = Object.prototype.hasOwnProperty.call(rules['原眉画法'], brow);
  const plan = matched ? rules['原眉画法'][brow] : rules['默认方案'];
  const adjustment = matched && Object.hasOwn(rules['脸型调整'], face) ? rules['脸型调整'][face] : '';
  const steps = [...plan['三步画法']];
  return {
    name: plan['推荐眉型'], reason: plan['推荐理由'] + adjustment, adjustment, steps, source: 'rules'
  };
}

module.exports = recommendBrows;
