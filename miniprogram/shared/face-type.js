const eyebrowName = require('./eyebrow-type');
const faceTypes = Object.freeze({
  pointed_face: '瓜子脸',
  oval_face: '椭圆脸',
  diamond_face: '菱形脸',
  round_face: '圆形脸',
  long_face: '长形脸',
  square_face: '方形脸',
  normal_face: '标准脸'
});

const legacyNames = new Map([
  ['圆脸', faceTypes.round_face],
  ['长脸', faceTypes.long_face],
  ['方脸', faceTypes.square_face]
]);

function displayReportFaces(report) {
  const { analysis, geometry } = report;
  const rawType = geometry?.raw?.features?.face?.face_type;
  function name(value) {
    const saved = value?.trim();
    if (saved === '暂未识别分类' && geometry?.provider === 'Face++' && rawType === 'normal_face') {
      return faceTypes.normal_face;
    }
    return legacyNames.get(saved) || value;
  }
  const display = { ...report, face: name(report.face) };
  if (analysis?.face) {
    display.analysis = { ...analysis, face: { ...analysis.face, label: name(analysis.face.label) } };
  }
  if (geometry?.classifications) {
    display.geometry = { ...geometry, classifications: {
      ...geometry.classifications, face: name(geometry.classifications.face)
    } };
  }
  const browCode = geometry?.raw?.features?.eyebrow?.eyebrow_type;
  if (geometry?.provider === 'Face++' && geometry.classifications && browCode) {
    display.geometry.classifications.brows = eyebrowName(browCode);
  }
  return display;
}

module.exports = { faceTypes, displayReportFaces };
