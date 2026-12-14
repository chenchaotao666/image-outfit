// One match per observed dimension. Never count missing evidence or use it as a middle level.
const { guides } = require('./style-interpretation');
const dimensions = ['volume','curvature','dynamics'];

function observations(values) {
  const traits = {};
  for (const key of dimensions) {
    const value = values[key];
    const level = Number.isInteger(value) && guides[key].levels[value];
    if (level) traits[key] = level.label;
  }
  return traits;
}

function matchedTraits(features, traits) {
  return dimensions.filter(key => traits[key] && features[key].includes(traits[key]));
}

module.exports = { dimensions, observations, matchedTraits };
