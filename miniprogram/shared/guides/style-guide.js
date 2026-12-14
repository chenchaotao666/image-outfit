const data = require('./style-guide-data');
const catalog = require('./style-catalog');
const { BASE } = require('../account-api');

function coverUrl(gender,index){
  const style=(gender==='女'?data.women:data.rules).styles[index];
  return style?.gender===gender ? style.thumbnail : '';
}

function view(report) {
  const gender = report.profile?.gender;
  const index = catalog.index(report);
  const style = (gender === '女' ? data.women : data.rules).styles.find(s=>s.index===index && s.gender===gender);
  if (!style) return { copy:data.copy, unknown:true };
  const audit = report.personalStyleAudit;
  const basis = (Number.isInteger(audit?.index) && audit.reason) || report.analysis?.details?.styleReason || data.copy.missingBasis;
  const url = file => BASE + '/style-guide/' + file.split('/').pop();
  // Each sheet has two columns and three rows. The six panels share one image URL.
  const offset = (512 - (style.splitX ?? 512)) / 512 * 100;
  const looks = style.looks.map(({cell, title, description}, i) => ({
    number:i+1, title, description,
    image:{ gender, src:style.localSheet,original:url(style.sheet), imageStyle:'left:'+(offset-(cell%2)*100)+'%;top:'+(-Math.floor(cell/2)*100)+'%;' }
  }));
  return { ...style, copy:data.copy, basis, cover:{ gender, src:style.localCover,original:url(style.cover) }, looks };
}
module.exports = {view, coverUrl, copy:data.copy};
