const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');
const {createHash} = require('node:crypto');

// The editor assigns new uploads a UUID. Keep original URLs for the lightbox.
const photo = /^yearbook-[a-f0-9-]+\.webp$/i;
hexo.extend.helper.register('print_url', src =>
  src.startsWith('/img/') && photo.test(src.slice(5)) ? '/previews/840/' + src.slice(5) : src);

hexo.extend.generator.register('preview-images', async () => {
  const cache = path.join(hexo.base_dir,'.tools','previews');
  await fs.mkdir(cache,{recursive:true});
  const routes = [];
  async function resize(src, name, sizes) {
    const original = await fs.readFile(path.join(hexo.source_dir, src));
    const hash = createHash('sha256').update(original).digest('hex');
    for (const [width,quality] of sizes) {
      const file = path.join(cache, hash + '-' + width + '-' + quality + '.webp');
      let data;
      try { data = await fs.readFile(file); }
      catch (err) {
        if (err.code !== 'ENOENT') throw err;
        data = await sharp(original).rotate().resize({width,withoutEnlargement:true}).webp({quality}).toBuffer();
        await fs.writeFile(file,data);
      }
      routes.push({path:'previews/' + width + '/' + name, data});
    }
  }
  const queue = (await fs.readdir(path.join(hexo.source_dir,'img'))).filter(name=>photo.test(name));
  async function worker() {
    while (queue.length) {
      const name = queue.shift();
      await resize('img/'+name,name,[[400,66],[840,72],[1400,74],[2000,78]]);
    }
  }
  await Promise.all([worker(),worker(),worker()]);
  await resize('n1000/assets/n1000-26.25-600-600-hero.png','rotor.webp',[[840,80]]);
  return routes;
});
