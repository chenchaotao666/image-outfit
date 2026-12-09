const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '../images/musinsa');
const manifestPath = path.join(root, 'sources.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const images = manifest.images || [];
const ids = new Set(images.map(r => r.sourceId));
const hashes = new Set(images.map(r => r.sha256));
function dimensions(b) {
  if (b[0] !== 255 || b[1] !== 216) throw Error('Expected JPEG');
  for (let i = 2; i + 8 < b.length;) {
    if (b[i++] !== 255) continue;
    const marker = b[i++];
    if (marker === 216 || marker === 217) continue;
    const n = b.readUInt16BE(i);
    if ([192,193,194].includes(marker)) return {width:b.readUInt16BE(i+5),height:b.readUInt16BE(i+3)};
    if (n < 2) break;
    i += n;
  }
  throw Error('Invalid JPEG');
}
for (const file of fs.readdirSync(root).filter(f => f.endsWith('.html') && f !== 'index.html')) {
  const html = fs.readFileSync(path.join(root,file),'utf8');
  const remote = [...new Set(html.match(/https[^\s"<>]+\.jpg[^\s"<>]*/g) || [])];
  for (const [tag] of html.matchAll(/<img[^>]+>/g)) {
    const sourceId = tag.match(/alt="snap_card_(\d+)"/)?.[1];
    const src = tag.match(/\ssrc="([^"]+)"/)?.[1];
    if (!sourceId || !src || ids.has(sourceId)) continue;
    const local = path.resolve(root, decodeURIComponent(src));
    if (!local.startsWith(root + path.sep) || !fs.existsSync(local)) continue;
    const bytes = fs.readFileSync(local);
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    if (hashes.has(sha256)) continue;
    const size = dimensions(bytes);
    const filename = `musinsa-${sourceId}.jpg`;
    fs.writeFileSync(path.join(root,filename),bytes,{flag:'wx'});
    images.push({sourceId,sourceUrl:`https://www.musinsa.com/snap/${sourceId}`,imageUrl:remote.find(u=>u.includes(path.basename(local))),filename,...size,bytes:bytes.length,sha256,importedFrom:file});
    ids.add(sourceId); hashes.add(sha256);
  }
}
const now = new Date().toISOString();
fs.writeFileSync(manifestPath,JSON.stringify({...manifest,source:'musinsa',requested:200,downloadedAt:now,images},null,2));
fs.writeFileSync(path.join(root,'index.html'),`<!doctype html><meta charset="utf-8"><title>MUSINSA 穿搭图库</title><style>body{font-family:system-ui;background:#f6f2ea;padding:24px}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:16px}article{background:white;padding:10px}img{width:100%;height:320px;object-fit:contain}small{display:block}</style><a href="../index.html">所有来源</a><h1>MUSINSA · ${images.length} 张</h1><p>从保存的公开网页提取。</p><main>${images.map(r=>`<article><img loading="lazy" src="${r.filename}"><a href="${r.sourceUrl}">原始穿搭页面</a><small>${r.width} × ${r.height}</small></article>`).join('')}</main>`);
const note = `已从保存网页提取 ${images.length} 张穿搭图片；目标 200 张，尚差 ${Math.max(0,200-images.length)} 张。`;
fs.writeFileSync(path.join(root,'下载说明.txt'),note+'\n来源链接见 sources.json。\n');
const statusPath = path.join(root,'../download-status.json');
const status = JSON.parse(fs.readFileSync(statusPath,'utf8'));
const entry = status.sources.find(s=>s.source==='musinsa');
Object.assign(entry,{count:images.length,bytes:images.reduce((n,r)=>n+r.bytes,0),status:images.length>=200?'complete':'partial',note});
status.updatedAt = now;
fs.writeFileSync(statusPath,JSON.stringify(status,null,2));
const indexPath = path.join(root,'../index.html');
let index = fs.readFileSync(indexPath,'utf8');
index = index.replace(/<article><a href="musinsa\/index.html">.*?<\/article>/s,`<article><a href="musinsa/index.html">MUSINSA · ${images.length} / 200 张</a><p>${note}</p><small>${(entry.bytes/1048576).toFixed(1)} MB · <a href="musinsa/sources.json">来源清单</a></small></article>`);
index = index.replace(/<p>共 \d+ 张.*?<\/p>/s,`<p>共 ${status.sources.reduce((n,s)=>n+s.count,0)} 张，按来源分类浏览。</p>`);
fs.writeFileSync(indexPath,index);
console.log(JSON.stringify({count:images.length,bytes:entry.bytes,dimensions:[...new Set(images.map(r=>`${r.width}x${r.height}`))]},null,2));
