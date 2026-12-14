const {faceRatios}=require('./face-ratios');
const width = 'outline.face.zygoma_length';
const length = 'outline.face.face_length';
const ratios = {
  眼宽与颧宽比: ['eyes.eyes.eye_width', width],
  眼高与脸长比: ['eyes.eyes.eye_height', length],
  鼻翼宽与颧宽比: ['nose.nose.nose_width', width],
  嘴宽与颧宽比: ['lips.mouth.mouth_width', width],
  唇厚与脸长比: ['lips.mouth.lip_thickness', length],
  眉宽与颧宽比: ['brows.eyebrow.brow_width', width],
  眉粗与脸长比: ['brows.eyebrow.brow_thick', length],
  下颌角宽与颧宽比: ['outline.face.mandible_length', width]
};

function volumeEvidence(geometry) {
  if (geometry?.provider !== 'Face++' || geometry.mock?.enabled) return null;
  return { relativeRatios:faceRatios(geometry, ratios) };
}

module.exports = { volumeEvidence };
