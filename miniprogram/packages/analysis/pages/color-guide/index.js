const store=require('../../../../shared/report-store');
const reports=require('../../../../shared/sample-report');
const colors=require('../../utils/color-guide');
const themedPage = require('../../../../shared/themed-page');
themedPage({
 data:{guide:null,missing:false},
 onLoad(q){const report=q.id?store.get(q.id):reports.preview(q.sample);if(!report)return this.setData({missing:true});this.setData({guide:colors.view(report)});},
 positions(){},
 colorPhoto(e){const src=e.currentTarget.dataset.src;if(wx.previewImage)wx.previewImage({current:src,urls:this.data.guide.sections.flatMap(s=>s.images.map(x=>x.src))});else this.setData({photo:src});},
 closePhoto(){this.setData({photo:null});}
});
