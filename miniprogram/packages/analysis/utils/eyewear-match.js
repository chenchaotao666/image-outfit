const tiers = ['优先试戴', '也可以试试', '也可以试试'];
const tryOn = {
  '椭圆框':'试戴时看镜片两侧的弧线能否自然衔接脸颊。',
  '方框':'试戴时比较方角的宽度，以及上框线与眉线的位置。',
  '圆框':'试戴时看看圆弧在颧骨附近的位置，微笑时下缘应留有空间。',
  '半框':'试戴时留意较突出的上框线，看视觉重心是否符合预期。',
  '倒梯形框':'试戴时留意上宽下窄的轮廓，比较上框外角和颧部的宽度。'
};

function frameOrder(rule) {
  return [rule['优先试戴'], ...rule['也可以试试']];
}

function matchFrames(face, matches) {
  if (!Object.prototype.hasOwnProperty.call(matches, face)) return null;
  const rule = matches[face];
  return frameOrder(rule).map((name, index) => {
    const tier = tiers[index];
    if (index === 0) return {name, tier, reason:rule['推荐理由']};
    return {name, tier, reason:tryOn[name]};
  });
}

module.exports = {tiers, frameOrder, matchFrames};
