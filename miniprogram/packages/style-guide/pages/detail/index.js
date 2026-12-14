const store = require('../../../../shared/report-store');
const reports = require('../../../../shared/sample-report');
const guide = require('../../../../shared/guides/style-guide');
const themedPage = require('../../../../shared/themed-page');

themedPage({
  data:{guide:null, missing:false, copy:guide.copy, failed:{}},
  onLoad(q) {
    const report = q.id ? store.get(q.id) : reports.preview(q.sample);
    if (!report) return this.setData({missing:true});
    this.setData({guide:guide.view(report)});
  },
  imageFailed(e) {
    this.setData({['failed.' + e.currentTarget.dataset.kind]:true});
  },
  retryImages() {
    this.setData({failed:{}});
  },
  previewImage(e) {
    const {guide} = this.data;
    const urls = [guide.cover.src, guide.looks[0].image.src];
    wx.previewImage({current:urls[e.currentTarget.dataset.kind==='cover'?0:1],urls});
  }
});
