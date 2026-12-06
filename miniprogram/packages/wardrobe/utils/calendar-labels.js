const years = require('./calendar-years');
const solarTerms = '小寒 大寒 立春 雨水 惊蛰 春分 清明 谷雨 立夏 小满 芒种 夏至 小暑 大暑 立秋 处暑 白露 秋分 寒露 霜降 立冬 小雪 大雪 冬至'.split(' ');
const monthNames = '正 二 三 四 五 六 七 八 九 十 十一 腊'.split(' ');
const dayNames = '初一 初二 初三 初四 初五 初六 初七 初八 初九 初十 十一 十二 十三 十四 十五 十六 十七 十八 十九 二十 廿一 廿二 廿三 廿四 廿五 廿六 廿七 廿八 廿九 三十'.split(' ');
const dayMs = 86400000;

function calendarLabels(year) {
  const start = Date.UTC(year, 0, 1);
  const lunar = [];
  for (const data of [years[year - 1], years[year]]) {
    let offset = (Date.parse(data.start + 'T00:00:00Z') - start) / dayMs;
    data.lengths.forEach((length, index) => {
      const afterLeap = data.leap > 0 && index >= data.leap;
      const name = (afterLeap && index === data.leap ? '闰' : '') + monthNames[index - Number(afterLeap)] + '月';
      for (let day = 0; day < length; day++, offset++) {
        if (offset >= 0) lunar[offset] = day === 0 ? name : dayNames[day];
      }
    });
  }
  return (month, day) => {
    const term = (month - 1) * 2 + Number(day > 15);
    const offset = (Date.UTC(year, month - 1, day) - start) / dayMs;
    return {lunarLabel:lunar[offset], solarTerm:years[year].terms[term] === day ? solarTerms[term] : ''};
  };
}

module.exports = calendarLabels;
