const catalogs = require('./style-radar-data');
const { validScores } = require('../../../shared/guides/style-catalog');
const { dimensions, observations, matchedTraits } = require('./style-match');

function presentation(report, names, index) {
  const copy = catalogs[report.profile.gender];
  const styles = copy?.styles;
  const primary = styles?.[names[index]];
  const saved = report.judgmentAudit?.dimensions;
  const values = {};
  for (const key of dimensions) {
    values[key] = saved == null ? report.analysis.details?.[key] : Array.isArray(saved) ? saved.find(d=>d?.id===key)?.result : null;
  }
  const traits = observations(values);
  const hasTraits = !!primary && dimensions.every(key => traits[key]);
  const audit = report.personalStyleAudit;
  const secondary = audit?.secondary;
  const scores = report.analysis.details?.styleScores;
  const scored = !!primary && validScores(scores, names.length, index, secondary?.index ?? report.analysis.details?.secondaryStyleIndex);
  const radar = names.map((name, i) => {
    const axis = { name, selected: i === index };
    if (scored) axis.score = scores[i];
    else if (scores == null && hasTraits) {
      const recorded = audit?.selection?.matches?.find(m=>m.index===i && m.label===name);
      if (Array.isArray(recorded?.matched) && recorded.matched.length<=dimensions.length) {
        axis.matches = recorded.matched.length;
      } else if (styles[name].features) {
        axis.matches = matchedTraits(styles[name].features,traits).length;
      }
    }
    return axis;
  });
  const complete = scored || (hasTraits && radar.every(axis=>Number.isInteger(axis.matches)));
  const reason = report.profile.gender==='女' && (audit?.reason || report.analysis.details?.styleReason);
  const story = primary ? {
    title:copy.title, label:names[index], canOpenGuide:true, complete,
    cover:require('../../../shared/guides/style-guide').coverUrl(report.profile.gender,index),
    subtitle:scored?'根据正脸照片评估各风格的视觉适配度':copy.subtitle,
    legend:scored?'每项满分 100 分，越靠外越适合。分值仅供造型参考。':copy.legend,
    secondary:secondary && secondary.index!==index && names[secondary.index]===secondary.label
      ? copy.secondary+'「'+secondary.label+'」' : '',
    before:copy.prefix, after:copy.suffix+
      (reason || (hasTraits ? dimensions.map(key=>copy.facePhrases[key][values[key]]).join('，')+'。' : ''))+
      primary.description
  } : null;
  return { radar, story };
}

// Only legacy reports use rings based on the number of shared traits.
function drawRadar(c, axes, width) {
  const center = width/2, radius = width*.316, font = Math.min(13, width*.039);
  const point = (a,r) => [center+Math.cos(a)*r,center+Math.sin(a)*r];
  const angles = axes.map((_,i) => -Math.PI/2 + i*2*Math.PI/axes.length);
  for (let ring=5;ring>=1;ring--) {
    c.beginPath();
    c.arc(center,center,radius*ring/5,0,Math.PI*2);
    c.setFillStyle('rgba(0,200,213,0.045)');
    c.fill();
    c.setStrokeStyle('#d7f6f8');
    c.setLineWidth(.6);
    c.stroke();
  }
  c.setTextAlign('center');
  c.setTextBaseline('middle');
  c.setFontSize(font);
  angles.forEach((a,i) => {
    const {name,selected,score} = axes[i];
    c.beginPath();
    c.moveTo(center,center);
    c.lineTo(...point(a,radius+5));
    c.setStrokeStyle('#9eeaf0');
    c.setLineWidth(.8);
    c.stroke();
    c.beginPath();
    c.moveTo(...point(a,radius+7));
    c.lineTo(...point(a-.026,radius+1));
    c.lineTo(...point(a+.026,radius+1));
    c.closePath();
    c.setFillStyle('#9eeaf0');
    c.fill();
    const x = center+Math.cos(a)*(radius+font*3);
    const y = center+Math.sin(a)*(radius+font*1.8);
    const pad = font*name.length/2+2;
    c.setFillStyle(selected?'#00aeb9':'#858f92');
    const labelX = Math.min(width-pad,Math.max(pad,x));
    c.fillText(name,labelX,score == null ? y : y-font*.56);
    if (score != null) c.fillText(String(score),labelX,y+font*.64);
  });
  const points = axes.map((axis,i) => {
    const fraction = axis.score != null ? axis.score/100 : axis.selected ? .92 : [.25,.4,.55,.70][axis.matches];
    return point(angles[i],radius*fraction);
  });
  const at = i => points[(i+points.length)%points.length];
  c.beginPath();
  c.moveTo(...points[0]);
  points.forEach(([x,y],i) => {
    const [px,py]=at(i-1), [nx,ny]=at(i+1), [qx,qy]=at(i+2);
    c.bezierCurveTo(x+(nx-px)/7,y+(ny-py)/7,nx-(qx-x)/7,ny-(qy-y)/7,nx,ny);
  });
  c.closePath();
  const fill=c.createLinearGradient(0,center-radius,0,center+radius);
  fill.addColorStop(0,'rgba(0,162,208,0.55)');
  fill.addColorStop(1,'rgba(0,235,213,0.45)');
  c.setFillStyle(fill);
  c.fill();
  c.setStrokeStyle('#00c4cf');
  c.setLineWidth(1.3);
  c.stroke();
  c.draw();
}
module.exports={presentation,drawRadar};
