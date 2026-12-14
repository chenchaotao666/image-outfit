// The model describes visual impressions separately from provider classifications.
const scales = {
  volume: {parts:['eyes','nose','lips','brows'], values:['大','中','小']},
  curvature: {parts:['outline','eyes','nose','lips','brows'], values:['直','适中','曲']}
};

function normalizePhotoStyle(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const result = {};
  for (const [id,{parts,values}] of Object.entries(scales)) {
    result[id] = {};
    for (const part of parts) {
      const value = raw[id]?.[part];
      result[id][part] = values.includes(value) ? value : null;
    }
  }
  return result;
}

function photoIssue(rule, result, evidence, observations) {
  if (result === null) return evidence || rule.reason;
  if (!evidence || !observations) return rule.reason;
  const volume = rule.id === 'volume';
  const values = Object.values(observations).filter(Boolean);
  if (volume && values.length < 2) return '至少需要看清两个部位的相对大小，才能判断面部量感。';
  if (!volume && (!observations.outline || values.length < 2))
    return '需要同时看清外轮廓和五官线条，才能判断整体曲直感。';
  const [first,neutral,last] = scales[rule.id].values;
  if (result === 2) {
    if (values.includes(neutral) || (values.includes(first) && values.includes(last))) return null;
    return '照片观察缺少支持整体居中的平衡依据，暂时无法定档。';
  }
  const direction = result < 2 ? first : last;
  if (!values.includes(direction)) return '照片中的局部观察无法支持该方向，暂时无法定档。';
  if (result === 0 || result === 4) {
    const parts = volume ? ['eyes','nose','lips'] : ['eyes','nose','lips','brows'];
    if ((!volume && observations.outline !== direction)
        || parts.filter(part => observations[part] === direction).length < 2)
      return '照片中同向特征不足以支持明显倾向，暂时无法区分相邻档位。';
  }
  return null;
}

module.exports = {normalizePhotoStyle,photoIssue};
