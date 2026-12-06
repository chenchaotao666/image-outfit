const store=require('../../../../shared/report-store');
const {preview}=require('../../../../shared/sample-report');
const women=require('../../utils/women-report');

function guideFor(report,section){
 const {analysis}=report, photos=women.view(report);
 if(section==='makeup'&&photos.makeup){
  return {title:'妆容与彩妆',cover:photos.makeupGallery[0].image,summary:photos.makeup.summary,parts:photos.makeup.parts};
 }
 if(section==='hair'){
  return {title:'发型与发色',cover:photos.hairstyles[0].image,summary:analysis.hair.summary,
   gallery:photos.hairstyles,parts:analysis.details.hairOptions.map(h=>({name:h.name,text:h.reason,tip:h.maintenance})),
   colors:analysis.hair.colors,notes:analysis.hair.limitations};
 }
 if(section==='occasions'){
  return {title:'场合着装',cover:photos.occasionGallery[2].image,light:true,summary:'结合时间、地点和活动安排，选择衣料、鞋履与配饰。',
   gallery:photos.occasionGallery,parts:analysis.occasions.map(o=>({name:o.occasion,text:o.recommendation}))};
 }
 return null;
}

const themedPage = require('../../../../shared/themed-page');
themedPage({
 data:{guide:null,missing:false},
 onLoad(query){
  const report=query.id?store.get(query.id):preview(query.sample);
  const guide=report?.profile?.gender==='女'&&report.analysis?.details?guideFor(report,query.section):null;
  if(!guide)return this.setData({missing:true});
  wx.setNavigationBarTitle({title:guide.title});
  this.setData({guide,demo:report.mode==='demo'});
 },
 previewPhoto(e){
  const src=e.currentTarget.dataset.src;
  wx.previewImage({current:src,urls:(this.data.guide.gallery||this.data.guide.parts).map(x=>x.image).filter(Boolean)});
 }
});
