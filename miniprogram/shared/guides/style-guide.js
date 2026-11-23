const data=require('./style-guide-data');
function view(report){
 const women=report.profile?.gender==='女';
 const catalog=require('./style-catalog'),audit=report.personalStyleAudit,index=catalog.index(report);
 const style=(women?data.women.styles:data.rules.styles).find(s=>s.index===index);
 const image=a=>a&&a.enabled&&(a.gender==='通用'||a.gender===report.profile?.gender)?{...a,boxStyle:a.region?'height:'+a.height+'rpx;':'',imageStyle:a.region?'top:-'+a.top+'rpx;':''}:null;
 if(!style)return {copy:data.copy,unknown:true};
 return {...style,copy:data.copy,basis:(Number.isInteger(audit?.index)?audit.reason:null)||report.analysis?.details?.styleReason||data.copy.missingBasis,cover:women?image(data.library.images.find(a=>a.id===style.looks[0].imageId)):image(data.library.cover),looks:style.looks.map((l,i)=>({...l,number:i+1,image:image(data.library.images.find(a=>a.id===l.imageId))}))};
}
module.exports={view,copy:data.copy};
