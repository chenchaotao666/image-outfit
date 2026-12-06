const store=require('../../../../shared/report-store'),reports=require('../../../../shared/sample-report'),seasons=require('../../utils/season-guide');
const themedPage = require('../../../../shared/themed-page');
themedPage({
 data:{guide:null,missing:false,photo:null},
 onLoad(q){const report=q.id?store.get(q.id):reports.preview(q.sample);if(!report)return this.setData({missing:true});this.setData({guide:seasons.view(report)});},
 openPhoto(e){this.setData({photo:e.currentTarget.dataset.src});},
 closePhoto(){this.setData({photo:null});}
});
