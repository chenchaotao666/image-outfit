function sample(profile){
 const p=profile||{gender:'男',age:28,height:175,weight:140};
 const features=[['brows','自然平眉','眉线相对平缓，眉峰过渡柔和。','保留自然眉峰，修整下缘杂毛，避免眉尾过细。'],['eyes','眼部线条柔和','示例眼部呈自然横向线条。','镜框上缘保持轻盈，减少厚重框线的遮挡。'],['nose','鼻部比例协调','示例仅展示正脸可见的鼻部轮廓。','用简洁的领口与镜框保持视觉平衡。'],['lips','自然唇形','唇线轮廓自然，示例不涉及精确厚度测量。','选择低对比度的领口配色，让面部成为视觉中心。'],['chin','下颌线条柔和','示例下巴向内收窄，轮廓转折较缓。','尝试中等宽度领口，避免过度拉长面部。'],['skin','以自然光复核外观','示例不对本人肤质、毛孔或皮肤健康作判断。','真实分析时光线和妆容会影响观察；肤质需要结合自述。']].map(([id,label,observation,advice])=>({id,label,observation,advice}));
 const outfits=[['春','轻盈的城市日常','米白牛津纺衬衫','灰蓝直筒长裤','鼠尾草绿轻外套','白色休闲鞋','深棕细腰带',['#d6dcca','#f0e8dc','#8d9da9']],['夏','清爽的低对比搭配','浅蓝亚麻短袖','米白轻薄长裤','无需外套','浅灰帆布鞋','银色简洁腕表',['#c6dae1','#efebe0','#a6aaa7']],['秋','温润的层次','奶油色细针织','深灰直筒长裤','烟棕轻结构西装','深棕乐福鞋','细纹围巾',['#b69d83','#eee5d2','#555b5d']],['冬','克制的暖意','浅灰高领针织','炭灰羊毛长裤','深海军蓝大衣','黑色短靴','灰蓝围巾',['#334452','#a5abae','#e2e1db']]].map(([season,title,top,bottom,layer,shoes,accessory,colors])=>({season,title,top,bottom,layer,shoes,accessory,colors,reason:'以柔和色彩与清晰线条衔接，使用材质层次增加细节。这里是预设示例，可用于体验报告结构。'}));
 const report={id:'demo-v2-'+Date.now(),schemaVersion:2,mode:'demo',date:new Date().toLocaleDateString('zh-CN'),createdAt:new Date().toISOString(),profile:{...p,age:Number(p.age),height:Number(p.height),weight:Number(p.weight)/2},preferences:{occasion:'日常休闲',style:'简洁耐看',maintenance:'轻松打理'},face:'椭圆倾向',style:'自然 · 精致',geometry:{status:'unavailable',metrics:[],reason:'示例报告不测量照片'},analysis:{summary:'以柔和中性色、适度结构与舒适比例建立日常风格，再用少量配饰增加精致感。本页为 V2 预设示例，不代表你的分析结果。',quality:{bodyVisible:false,issues:[]},face:{label:'椭圆倾向',observations:['轮廓过渡柔和','脸型结论为示例'],confidence:'low',limitations:['请使用自己的照片生成真实报告']},body:{label:'未评估身形',recommendations:['补充完整全身照后，可获得照片可见的身形建议。']},style:{keywords:['自然','精致'],tips:['用直线剪裁平衡柔和轮廓','让领口与面部保留适当空间','将点缀色控制在小面积'],summary:'先建立舒适、整洁的基础，再通过细节强化风格。'},color:{label:'柔和清爽配色',summary:'建议从中明度、适度彩度的颜色开始试穿，在自然光下比较效果。',palette:[{name:'雾蓝',hex:'#9aafb9',usage:'衬衫与内搭'},{name:'暖米白',hex:'#e9e1cf',usage:'大面积基础色'},{name:'鼠尾草',hex:'#a4b29a',usage:'外套点缀'},{name:'烟棕',hex:'#9f8771',usage:'鞋包与配饰'},{name:'炭灰',hex:'#515e62',usage:'裤装与大衣'}]},wardrobe:[],occasions:[{occasion:'商务通勤',recommendation:'浅色衬衫、轻结构西装与深色直筒裤，搭配干净的乐福鞋。通过领口和面料体现正式度。'},{occasion:'周末休闲',recommendation:'选择透气针织或棉质上装，搭配直筒牛仔裤与简洁运动鞋。用轻外套应对温差。'},{occasion:'社交聚会',recommendation:'在低对比配色中加入一件有纹理的外套或配饰，保持轮廓简洁，避免多个视觉重点。'}],hair:{summary:'优先考虑自然分区与适度顶部蓬松，根据实际发质调整。',styles:['自然侧分','短碎纹理','轻盈层次'],colors:['自然黑','柔和深棕'],limitations:['发质、发量与发际线需要实际确认']},warnings:['本页为预设示例，未对照片进行推断。'],details:{features,volume:2,curvature:2,dynamics:2,lightness:2,chroma:3,temperature:'unknown',styleIndex:2,styleReason:'示例以简洁线条和柔和配色为主，推荐儒雅精致与随性自然方向。雷达数值为规则示意，不是测量概率。',glasses:[{"name":"椭圆框","reason":"椭圆弧线能呼应这份示例的柔和轮廓，先试框宽接近脸宽的款式。","tier":"最合适"},{"name":"方框","reason":"想让轮廓更利落时，可以对比方框的转角。","tier":"一般"},{"name":"圆框","reason":"圆框更强调曲线，试戴时看看镜片下缘是否碰脸。","tier":"一般"},{"name":"半框","reason":"本例希望镜框上下线条均衡，上缘较重的半框可稍后再试。","tier":"不推荐"},{"name":"倒梯形框","reason":"本例偏好柔和线条，倾斜明显的框边会更抢眼。","tier":"不推荐"}],browAdvice:'眉头顺毛轻扫，眉峰微微挑起，眉尾向外收尖。',browRecommendation:{name:'剑眉',reason:'示例选择微挑的眉峰，给柔和的轮廓添一点利落感。',steps:['眉头顺毛轻扫','眉峰微微挑起','眉尾向外收尖']},outfits,hairOptions:[{name:'自然侧分',reason:'适度露出额头，保持线条干净。',maintenance:'吹干时顺分缝整理，少量定型即可。'},{name:'短碎纹理',reason:'用轻微纹理增加层次，侧面避免过度膨胀。',maintenance:'适合愿意简单造型的人；具体长度请与发型师确认。'},{name:'轻盈层次',reason:'通过两侧和顶部的层次调整整体比例。',maintenance:'发质细软时需更轻的造型产品，避免压塌。'}]}}};
 if(p.gender==='女')applyWomenSample(report);
 return report;
}

function applyWomenSample(report){
 const a=report.analysis, d=a.details;
 report.versions={styleCatalog:require('./guides/style-catalog').womenCatalog};
 report.style='浪漫妩媚';
 a.style={keywords:['浪漫','垂坠'],summary:'以柔软面料和自然腰线延续轮廓，再用一件轻结构外套收住整体。',tips:['选择垂感衬衫或裹身剪裁','让裙摆和阔腿裤保留活动空间','用小包或细耳饰呼应衣料光泽']};
 d.styleIndex=5;
 d.styleReason='示例以柔和的轮廓为起点，选择浪漫妩媚方向，用垂坠面料与腰侧收褶延续曲线。';
 d.browRecommendation={name:'柔弧眉',reason:'示例用圆缓的眉峰延续柔和的轮廓。',steps:['眉头沿毛流轻扫','眉峰轻抬并柔化转折','沿原有眉尾补齐空隙']};
 d.browAdvice=d.browRecommendation.steps.join('，');
 const outfits=[
  ['春','薄针织与浅色半裙','奶油白开衫','浅蓝伞裙','浅卡其短风衣','奶油色平底鞋','小号棕色肩包'],
  ['夏','轻盈的腰线','亚麻短袖衬衫','浅绿垂感阔腿裤','薄针织披肩','浅棕凉鞋','草编小包'],
  ['秋','莓色与柔软针织','莓色细针织','雾灰百褶半裙','米色短外套','深棕乐福鞋','珍珠耳钉'],
  ['冬','长外套与直筒裤','米白高领打底','炭灰羊毛直筒裤','烟棕长大衣','深棕短靴','灰蓝围巾']
 ];
 const palettes=[['#f3e7d4','#b3cbd8','#b39d87'],['#f1e8d6','#b4cbb9','#ad8c70'],['#884c60','#b3b3bc','#e5d8c4'],['#e6ddcd','#59595c','#95765f']];
 d.outfits=outfits.map(([season,title,top,bottom,layer,shoes,accessory],i)=>({season,title,top,bottom,layer,shoes,accessory,colors:palettes[i],reason:'用'+top+'衔接'+bottom+'，鞋包延续衣料中的颜色。'}));
 a.occasions=[
  {occasion:'商务通勤',recommendation:'用垂感衬衫和直筒裤建立清楚的腰线，配轻结构西装与能放文件的托特包。'},
  {occasion:'周末休闲',recommendation:'柔软开衫搭配棉质半裙与平底鞋，斜挎小包留出双手。'},
  {occasion:'社交聚会',recommendation:'以裹身连衣裙或缎面上衣配阔腿裤，选择一对小耳饰呼应面料光泽。'}
 ];
 d.hairOptions=[
  {name:'锁骨层次',reason:'在锁骨附近留出活动空间，两侧层次顺着脸侧落下。',maintenance:'吹干发根后，将发尾向内轻轻带过。'},
  {name:'利落短波波',reason:'下颌附近的整齐发尾和柔和侧分形成对照。',maintenance:'顺着分缝吹干，用圆梳整理侧面弧度。'},
  {name:'长发柔卷',reason:'从颧骨以下开始的松卷让脸侧留白。',maintenance:'将头发分束整理，只在中段和发尾保留弧度。'}
 ];
 a.hair={summary:'可比较锁骨层次、短波波与柔和长卷，按希望保留的长度和打理时间选择。',styles:d.hairOptions.map(x=>x.name),colors:['自然黑','柔和栗棕'],limitations:['实际发量与发质需在剪发前确认。']};
 d.makeup={summary:'示例以柔弧眉和低饱和玫瑰色呼应柔软的穿搭线条，把光泽留在唇部。',brows:'用灰棕色顺着眉毛补空隙，眉峰以轻弧线过渡。',eyes:'用浅米棕晕开眼窝，细眼线贴近睫毛根部。',cheeks:'在笑肌外侧薄扫柔粉色，向外晕开边缘。',lips:'先薄涂玫瑰豆沙色，再在自然光下与上衣比较。'};
}
function preview(kind){
 return kind==='women'?sample({gender:'女',age:28,height:165,weight:110}):sample();
}
module.exports = {sample,preview};
