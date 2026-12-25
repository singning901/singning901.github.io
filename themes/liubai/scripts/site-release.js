// Only publish a digest for comparing the two public sites.
const { createHash } = require('node:crypto');
hexo.extend.filter.register('after_generate', async function () {
  const hash = createHash('sha256');
  for (const file of hexo.route.list().sort()) {
    if (file === 'site-release.json') continue;
    const part = createHash('sha256');
    for await (const chunk of hexo.route.get(file)) part.update(chunk);
    hash.update(file).update('\0').update(part.digest());
  }
  hexo.route.set('site-release.json', JSON.stringify({ version: hash.digest('hex').slice(0,24) }));
});
