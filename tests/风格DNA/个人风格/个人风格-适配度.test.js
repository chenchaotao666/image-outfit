const test = require('node:test');
const assert = require('node:assert/strict');
const { validate } = require('../../../server/analysis/details');
const { preview } = require('../../../miniprogram/shared/sample-report');
const { view } = require('../../../miniprogram/packages/analysis/utils/report-v2');
const { drawRadar } = require('../../../miniprogram/packages/analysis/utils/style-radar');

for (const [kind, gender, scores] of [
  ['women', '女', [0, 55, 88, 30, 40, 45, 78, 60, 50]],
  ['men', '男', [0, 55, 100, 30, 40, 78]]
]) {
  test(gender+'性适配度按目录顺序保留，雷达图半径直接取分数', () => {
    const report = preview(kind);
    const secondary = scores.indexOf(78);
    const raw = { ...report.analysis.details, styleIndex:2, secondaryStyleIndex:secondary, styleScores:scores };
    const context = { gender, requireStyleScores:true, styleCandidates:{ primary:[2], eligible:[2,secondary] } };
    const output = validate(raw, context);
    assert.deepEqual(output.styleScores, scores);
    Object.assign(report.analysis.details, output);
    const vm = view(report);
    assert.equal(vm.styleStory.complete, true);
    assert.deepEqual(vm.radar.map(axis=>axis.score), scores);
    const labels = [], radii = [];
    const ctx = new Proxy({
      fillText(text){ labels.push(text); },
      bezierCurveTo(a,b,c,d,x,y){ radii.push(Math.round(Math.hypot(x-150,y-150)/(.316*300)*100)); },
      createLinearGradient(){ return { addColorStop(){} }; }
    }, { get:(obj,key)=>obj[key] || (()=>{}) });
    drawRadar(ctx, vm.radar, 300);
    assert.deepEqual(radii, [...scores.slice(1), scores[0]]);
    assert.deepEqual(labels, vm.radar.flatMap(axis=>[axis.name,String(axis.score)]));
    for (const invalid of [null, undefined, scores.slice(1), [...scores,0],
      ...[-1, 101, 0.5, '5', scores[2], 79].map(n=>[n,...scores.slice(1)])]) {
      assert.throws(()=>validate({...raw,styleScores:invalid},context), {code:'INVALID_MODEL_OUTPUT'});
    }
    const missing = validate({...raw,styleIndex:null,secondaryStyleIndex:null,styleScores:null},context);
    assert.equal(missing.styleScores,null);
  });
}
