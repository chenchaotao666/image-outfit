// Encode the original PNGs for offline use. Keep each asset in its consumer's subpackage.
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');
const root = path.resolve(__dirname, '..');
const source = path.join(root,'config/llm-prompt/风格DNA/个人风格/风格展示详情');
const thumbs = path.join(root,'miniprogram/packages/analysis/assets/style-covers');
const images = path.join(root,'miniprogram/packages/style-guide/illustrations');

async function build() {
  for (const dir of [thumbs,images]) await fs.mkdir(dir,{recursive:true});
  let bytes = 0;
  for (const gender of ['男','女']) {
    const folder = path.join(source,gender);
    for (const file of await fs.readdir(folder)) {
      if (!file.endsWith('.json')) continue;
      const style = JSON.parse(await fs.readFile(path.join(folder,file),'utf8'));
      const id = (gender === '男' ? 'm' : 'w') + style.index;
      if (!Number.isInteger(style.index) || style.gender !== gender) throw Error(file);
      for (const [key,kind,width,quality] of [['cover','cover',704,68],['sheet','looks',896,65]]) {
        const stem = id + '-' + kind;
        if (style[key] !== '../图片/' + stem + '.png') throw Error('请检查图片路径 '+file);
        const original = path.resolve(folder,style[key]);
        const info = await sharp(original).resize(width).webp({quality}).toFile(path.join(images,stem+'.webp'));
        bytes += info.size;
        if (key === 'cover') await sharp(original).resize(160).webp({quality:60}).toFile(path.join(thumbs,id+'.webp'));
      }
    }
  }
  console.log('Style guide images: ' + bytes + ' bytes');
}
build().catch(err=>{console.error(err);process.exitCode=1});
