// Coordinates use the displayed image, normalized to 0–1000 on each axis.
function validOutlines(outlines) {
  if (!Array.isArray(outlines) || !outlines.length || outlines.length > 6) return false;
  return outlines.every(points => {
    if (!Array.isArray(points) || points.length < 3 || points.length > 64) return false;
    if (!points.every(p => Array.isArray(p) && p.length === 2 &&
      p.every(n => Number.isFinite(n) && n >= 0 && n <= 1000))) return false;
    const area = points.reduce((sum, [x,y], i) => {
      const [nextX,nextY] = points[(i+1) % points.length];
      return sum + x * nextY - nextX * y;
    }, 0);
    return Math.abs(area) >= 2;
  });
}
function validBox(box) {
  return Array.isArray(box) && box.length === 4 && box.every(n=>Number.isFinite(n) && n>=0 && n<=1000) &&
    box[2]-box[0]>=3 && box[3]-box[1]>=3;
}
module.exports = { validOutlines, validBox };
