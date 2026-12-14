const { sample } = require('../../miniprogram/packages/analysis/utils/report-v2');
const judgment = require('../../server/styling/style-judgment');
const rules = judgment.load();

// 与检测分类有意不同，便于发现旧分类覆盖本次照片判断的回归。
function geometry(mock = false) {
  const g = structuredClone(require('../../config/mock/Face检测数据.json').geometry);
  g.mock = { enabled: mock };
  Object.assign(g.classifications, { face: '方形脸', chin: '方下巴', eyes: '大眼', brows: '粗眉', lips: '厚唇' });
  return g;
}

function analysis() {
  const a = structuredClone(require('../ai-fixture.cjs'));
  a.details = sample().analysis.details;
  Object.assign(a.details, {
    volume: 2, curvature: 3, dynamics: 1,
    photoStyle: {
      volume: { eyes: '中', nose: '中', lips: '大', brows: '中' },
      curvature: { outline: '直', eyes: '曲', nose: '适中', lips: '曲', brows: '适中' }
    },
    scaleEvidence: {
      volume: '眼鼻比例适中，唇部略有分量，整体留白均衡。',
      curvature: '下颌有转折，眼睑与唇缘的弧线更突出。',
      dynamics: '眉眼形成局部重点，其他线条变化适中。',
      temperature: '光线不足', lightness: '明度待核对', chroma: '纯度待核对'
    },
    styleIndex: 1, styleReason: '眼唇弧线明显、眉眼重点突出，适合局部变化。',
    photoColor: { lightness: null, chroma: null },
    makeup: { summary: '自然', brows: '眉线', eyes: '眼线', cheeks: '腮红', lips: '唇色' }
  });
  return a;
}

function assess(key, value, observations, reason) {
  const a = analysis();
  a.details[key] = value;
  a.details.photoStyle[key] = observations;
  if (reason !== undefined) a.details.scaleEvidence[key] = reason;
  const audit = judgment.apply(a, {}, rules, { hasFacePhoto: true });
  return audit.dimensions.find(item => item.id === key);
}

module.exports = { geometry, analysis, assess, rules };
