const {faceRatios}=require('./face-ratios');
const proportions = {
  额宽与颧宽比: ['outline.face.tempus_length','outline.face.zygoma_length'],
  下颌角宽与颧宽比: ['outline.face.mandible_length','outline.face.zygoma_length'],
  眼睛高宽比: ['eyes.eyes.eye_height','eyes.eyes.eye_width'],
  嘴巴高宽比: ['lips.mouth.mouth_height','lips.mouth.mouth_width']
};
const angleNames = new Map([
  ['outline.face.E','下颌角度'], ['chin.jaw.jaw_angle','下巴角度'],
  ['brows.eyebrow.brow_camber_angle','眉毛弯度'], ['brows.eyebrow.brow_uptrend_angle','眉毛挑度'],
  ['eyes.eyes.angulus_oculi_medialis','内眦角度'], ['lips.mouth.angulus_oris','嘴角角度']
]);

function curvatureEvidence(g) {
  if (g?.provider !== 'Face++' || g.mock?.enabled) return null;
  const angles = {};
  for (const m of g.metrics || []) {
    if (angleNames.has(m.id) && m.provider === 'Face++' && m.status === 'available'
        && m.unit === 'degree' && Number.isFinite(m.value)) angles[angleNames.get(m.id)] = m.value;
  }
  const ratios = faceRatios(g, proportions);
  const metricIds = Object.entries(proportions).filter(([key]) => ratios[key] !== null).flatMap(([,ids]) => ids);
  for (const [id,name] of angleNames) if (Object.hasOwn(angles,name)) metricIds.push(id);
  return { angles, proportions:ratios, metricIds:[...new Set(metricIds)] };
}

module.exports = { curvatureEvidence };
