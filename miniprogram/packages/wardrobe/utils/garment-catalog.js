const groups = {
  上装:['T恤','衬衫','毛衣','卫衣','背心吊带','Polo衫','长袖T恤','雪纺衫','马甲背心','运动上衣','其他'],
  下装:['牛仔裤','休闲裤','西裤','短裤','半身裙','运动裤','阔腿裤','打底裤','工装裤','其他'],
  裙装:['连衣裙','吊带裙','衬衫裙','礼服裙','连体裤','长款连衣裙','其他'],
  外套:['风衣','大衣','羽绒服','夹克','西装外套','开衫','棉服','皮衣','牛仔外套','冲锋衣','其他'],
  鞋:['运动鞋','高跟鞋','平底鞋','靴子','凉鞋','乐福鞋','短靴','拖鞋','帆布鞋','皮鞋','户外鞋','其他'],
  包:['单肩包','斜挎包','双肩包','手提包','钱包','托特包','腋下包','腰包胸包','手拿包','其他'],
  配饰:['帽子','围巾','腰带','首饰','眼镜','手表','发饰','太阳镜','棒球帽','手套','领带领结','项链','耳环','戒指','手链手镯','胸针','其他'],
  内衣及更多:['内衣','文胸','袜子','打底裤袜','睡衣家居服','泳装','其他']
};
const colors = {米白:'#e9e2ce',白色:'#fff',黑色:'#222',灰色:'#96938e',驼色:'#ae946c',棕色:'#86634c',红色:'#c4524a',粉色:'#db9d98',橙色:'#d39b67',黄色:'#d1b34f',绿色:'#789071',蓝色:'#6389aa',藏青:'#354563',紫色:'#958199'};
const fabrics = require('../../../shared/fabric-swatches');
const choices = {season:['春季','夏季','秋季','冬季','四季'],color:Object.keys(colors),fabric:require('../../../shared/garment-fabrics').choices,pattern:['纯色','条纹','格纹','印花','波点','字母','图案'],fit:['宽松','合身','修身'],length:['短款','常规','长款'],sleeve:['无袖','短袖','五分袖','七分袖','长袖'],thickness:['薄','适中','厚'],style:['简约','通勤','甜美','复古','街头','运动','法式','学院','休闲','优雅'],occasion:['通勤','约会','运动','旅行','居家','聚会','度假','面试','日常','宴会'],sort:['最近添加','最早添加','价格高→低','价格低→高','最常穿','最少穿','最多搭配','最少搭配']};

const sections = [
  {title:'基本信息',fields:{category:'分类',season:'季节',color:'主色',fabric:'材质',pattern:'图案',fit:'版型',length:'长度',sleeve:'袖长',thickness:'厚薄',temperature:'适穿温度'}},
  {title:'风格与场景',fields:{style:'风格',occasion:'场景',tags:'标签'}},
  {title:'购买 · 收纳',fields:{brand:'品牌',size:'尺码',price:'购入价',purchaseDate:'购入日期',location:'收纳位置',notes:'收纳备注'}}
];
const labels = Object.assign({name:'名称',styleNote:'小奇建议',sort:'排序'}, ...sections.map(group=>group.fields));

// Fields the photo model can populate. Acquisition, storage and wear history come from the owner.
const commonSizes = ['XS','S','M','L','XL','XXL','均码'];
const recognizedFields = ['name','category','season','color','fabric','pattern','fit','length','sleeve','thickness',
  'temperature','style','occasion','tags','styleNote','brand','size'];
const recognitionLabels = Object.fromEntries(recognizedFields.map(key => [key,labels[key]]));

function recognitionCategories(categories = []) {
  const merged = new Map(Object.entries(groups).map(([name, children]) => [name, new Set(children)]));
  for (const category of categories) {
    if (category.hidden) continue;
    const family = ({内搭:'上装',鞋子:'鞋',包包:'包'})[category.name] || category.name;
    const legacy = /^category-\d+$/.test(category.id || '');
    const children = category.children.filter(child => !category.hiddenChildren?.includes(child) &&
      !(legacy && require('../../../shared/closet-store').isDefaultCategory(category,child)));
    if (legacy && !merged.has(family) && !children.length) continue;
    if (!merged.has(family)) merged.set(family, new Set());
    for (const child of children) merged.get(family).add(child);
  }
  return Array.from(merged, ([name, children]) => ({name, children:[...children]}));
}

module.exports = {commonSizes, groups, colors, choices, fabrics, sections, labels, recognitionLabels, recognitionCategories};
