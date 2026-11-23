// Editorial examples cropped from the supplied 报告详情/女性 references.
const photoRoot='/assets/report/women/';
const beautyRoot='/packages/analysis/assets/women/';
const pictures=(root,key,rows)=>rows.map(([title,note],i)=>({image:root+key+'-'+i+'.jpg',title,note}));

function view(report) {
 const result=report.analysis.details.makeup;
 return {
  looks:pictures(photoRoot,'season',[
   ['亮色外套与浅色裙摆','用短裙或轻裤脚留出脚踝，减轻长外套的分量。'],
   ['针织与轻纱','用深色上衣收住上半身，让浅色裙摆成为重点。'],
   ['白衬衫与浅绿半裙','把上衣下摆收在腰际，用小包连接上下装。'],
   ['红色长外套','长外套扣合后保留纵向线条，内搭和靴子采用近似深色。']
  ]),
  occasionGallery:pictures(photoRoot,'occasion',[
   ['聚会 · 层叠裙摆','简洁上装配有层次的裙摆，把装饰集中在腰线以下。'],
   ['正式活动 · 连体裤','用同色裤装延续竖直线条，以腰带调节比例。'],
   ['通勤 · 黑白分色','柔软上衣搭配挺括长裤，鞋包延续下装颜色。'],
   ['城市休闲 · 彩色上衣','以彩色短袖和宽松浅色长裤搭配，方便活动。']
  ]),
  hairstyles:pictures(beautyRoot,'hair',[
   ['中长发外翻','发尾向外舒展，脸侧保留轻盈的层次。'],['长发柔卷','让卷度从中段开始，顶部保留自然分缝。'],
   ['短波波','用下颌附近的发尾强调轮廓，收拢两侧的体积。'],['锁骨层次','用脸侧短层次衔接发尾，打理时留出空气感。']
  ]),
  makeupGallery:pictures(beautyRoot,'makeup',[
   ['柔雾裸妆','把重点放在柔和眉眼与低饱和唇色。'],['红唇造型','让唇色成为重点，眼部线条保持干净。'],
   ['清透粉调','比较腮红与唇色的深浅，让两处颜色呼应。'],['暖棕眉眼','用柔和棕色晕染眼窝，先薄涂再加深。']
  ]),
  makeup:result?{summary:result.summary,parts:[['brows','眉形与眉色'],['eyes','眼影与眼线'],['cheeks','腮红位置'],['lips','唇色与质地']].map(([key,name])=>({name,image:beautyRoot+'beauty-'+key+'.jpg',text:result[key]}))}:null
 };
}
module.exports={view};
