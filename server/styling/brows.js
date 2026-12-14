const rules = require('../../config/llm-prompt/形象DNA/眉型推荐/眉型推荐-推荐规则.json');
const recommendBrows = require('../../miniprogram/packages/analysis/utils/recommend-brows');

function apply(analysis, geometry) {
  const recommendation = recommendBrows(geometry, rules);
  analysis.details.browRecommendation = recommendation;
  analysis.details.browAdvice = recommendation.steps.join('；');
}

module.exports = {apply};
