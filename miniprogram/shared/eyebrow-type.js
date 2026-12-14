const names = new Map([
  ['bushy_eyebrows', '粗眉'],
  ['eight_eyebrows', '八字眉'],
  ['raise_eyebrows', '上挑眉'],
  ['straight_eyebrows', '一字眉'],
  ['round_eyebrows', '拱形眉'],
  ['arch_eyebrows', '柳叶眉'],
  ['thin_eyebrows', '细眉'],
  ['normal_eyebrows', '标准眉']
]);

module.exports = code => names.get(code) || '暂未识别分类';
