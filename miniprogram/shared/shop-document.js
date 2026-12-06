// The shop and the retired request board used the same account document.
function shopDocument(kind, value) {
  if (kind !== 'bangda' || !value || typeof value !== 'object') return value;
  const outfits = Array.isArray(value.outfits) ? value.outfits : [];
  if (!('requests' in value) && !outfits.some(item => item && typeof item === 'object' && 'requestId' in item)) return value;
  const clean = { ...value };
  delete clean.requests;
  const proposals = new Set(outfits.filter(item => item?.requestId).map(item => item.id));
  if (Array.isArray(value.outfits)) {
    clean.outfits = outfits.filter(item => !item?.requestId).map(item => {
      if (!item || typeof item !== 'object' || !('requestId' in item)) return item;
      const { requestId, ...outfit } = item;
      return outfit;
    });
  }
  if (proposals.size) {
    const retained = ids => ids.filter(id => !proposals.has(id));
    for (const key of ['likes', 'favorites']) {
      if (Array.isArray(value[key])) clean[key] = retained(value[key]);
    }
    if (Array.isArray(value.topics)) clean.topics = value.topics.map(topic =>
      Array.isArray(topic?.items) ? { ...topic, items: retained(topic.items) } : topic);
    if (value.comments) {
      clean.comments = { ...value.comments };
      for (const id of proposals) delete clean.comments[id];
    }
  }
  return clean;
}

module.exports = { shopDocument };
