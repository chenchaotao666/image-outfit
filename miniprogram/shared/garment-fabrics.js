const choices = ['棉','麻','牛仔','皮质','涤纶','蕾丝','翻毛皮','漆皮','皮草','雪纺','毛线/针织','马海毛/长绒毛','圈圈毛','纱质','毛呢','羊绒','丝绸/丝光棉','粗毛线/针线','毛绒/针织','细毛线/针线','其它'];
const aliases = {
  纯棉:'棉',全棉:'棉',棉质:'棉',cotton:'棉',麻布:'麻',亚麻:'麻',苎麻:'麻',linen:'麻',
  丹宁:'牛仔',denim:'牛仔',聚酯纤维:'涤纶',polyester:'涤纶',
  皮革:'皮质',真皮:'皮质',牛皮:'皮质',羊皮:'皮质',猪皮:'皮质',鳄鱼皮:'皮质',人造皮革:'皮质',pu:'皮质',leather:'皮质',
  麂皮:'翻毛皮',绒面皮:'翻毛皮',suede:'翻毛皮',人造皮草:'皮草',fur:'皮草',lace:'蕾丝',chiffon:'雪纺',
  毛线:'毛线/针织',针织:'毛线/针织',平纹针织:'毛线/针织',罗纹针织:'毛线/针织',汗布:'毛线/针织',knit:'毛线/针织',
  马海毛:'马海毛/长绒毛',长绒毛:'马海毛/长绒毛',长毛绒:'马海毛/长绒毛',mohair:'马海毛/长绒毛',
  欧根纱:'纱质',网纱:'纱质',薄纱:'纱质',呢料:'毛呢',粗花呢:'毛呢',cashmere:'羊绒',
  真丝:'丝绸/丝光棉',蚕丝:'丝绸/丝光棉',丝绸:'丝绸/丝光棉',丝光棉:'丝绸/丝光棉',silk:'丝绸/丝光棉',
  粗毛线:'粗毛线/针线',粗针织:'粗毛线/针线',毛绒:'毛绒/针织',细毛线:'细毛线/针线',细针织:'细毛线/针线',
  其他:'其它',other:'其它',羊毛:'其它',wool:'其它',氨纶:'其它',spandex:'其它',elastane:'其它',锦纶:'其它',尼龙:'其它',nylon:'其它'
};
function normalizeFabrics(value, unknown = true) {
  const result = [];
  function add(raw) {
    const name = raw.trim().replace(/(?:面料|织物|布料)$/, '');
    if (!name || /^(未知|不详|无法判断|不确定|待补充|无|unknown|null|none|n\/a)$/i.test(name)) return;
    const mapped = choices.includes(name) ? name : aliases[name.toLowerCase()];
    if (mapped) {result.push(mapped);return;}
    // Slash is part of canonical labels, so only split after exact matching.
    if (name.includes('/')) {name.split('/').forEach(add);return;}
    const texture = ['粗针织','细针织','平纹针织','罗纹针织','针织','牛仔','蕾丝','雪纺','翻毛皮','漆皮','圈圈毛','毛呢'].find(v=>name.endsWith(v));
    if (texture) result.push(aliases[texture] || texture);
    else if (unknown) result.push('其它');
  }
  [].concat(value || []).filter(v=>typeof v==='string').forEach(v=>v.split(/[、,，·；;]/).forEach(add));
  return [...new Set(result)];
}
module.exports = {choices, normalizeFabrics};
