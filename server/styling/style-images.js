const fs = require('node:fs/promises');
const path = require('node:path');
const { ApiError } = require('../contract');
const folder = path.resolve(__dirname, '../../config/llm-prompt/风格DNA/个人风格/风格展示详情/图片');

async function serveStyleImage(req, res, pathname) {
  const match = /^\/api\/style-guide\/((?:w[0-8]|m[0-5])-(?:cover|looks)\.png)$/.exec(pathname);
  if (!match || req.method !== 'GET') return false;
  const bytes = await fs.readFile(path.join(folder, match[1])).catch(error => {
    if (error.code === 'ENOENT') throw new ApiError('NOT_FOUND', '风格图片不存在', 404);
    throw error;
  });
  res.writeHead(200, {
    'Content-Type': 'image/png', 'Content-Length': bytes.length,
    'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff'
  });
  res.end(bytes);
  return true;
}
module.exports = { serveStyleImage };
