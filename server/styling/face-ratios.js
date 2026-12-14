// Compare positive lengths from the same Face++ detection only.
function faceRatios(geometry, ratios) {
  const values = new Map();
  for (const m of geometry.metrics || []) {
    if (m.provider === 'Face++' && m.status === 'available' && m.unit === 'provider_length'
        && Number.isFinite(m.value) && m.value > 0) values.set(m.id, m.value);
  }
  const relativeRatios = {};
  for (const [name, [a,b]] of Object.entries(ratios)) {
    const ratio = values.get(a) / values.get(b);
    relativeRatios[name] = Number.isFinite(ratio) && ratio > 0 ? Number(ratio.toPrecision(4)) : null;
  }
  return relativeRatios;
}

module.exports = { faceRatios };
