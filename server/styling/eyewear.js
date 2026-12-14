const matches = require('../../config/llm-prompt/形象DNA/眼镜推荐/眼镜推荐-推荐规则.json');
const {matchFrames} = require('../../miniprogram/packages/analysis/utils/eyewear-match');

function apply(analysis, geometry) {
  const face = geometry.provider === 'Face++' ? geometry.classifications?.face : undefined;
  analysis.details.glasses = matchFrames(face, matches) || [];
}

module.exports = {apply};
