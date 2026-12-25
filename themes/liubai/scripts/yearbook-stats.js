/* 首页「摄影年鉴」入口的统计数字，直接读 source/yearbook 的年鉴数据。
   以后在管理面板增删照片，不用再记着手动改首页文案。 */
const fs = require('fs');
const path = require('path');

function readYearbookStats() {
  const file = path.join(hexo.source_dir, 'yearbook', 'assets', 'js', 'yearbook-data.js');
  try {
    const source = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    const start = source.indexOf('{');
    const end = source.lastIndexOf('}');
    if (start < 0 || end < start) throw new Error('YEARBOOK payload missing');
    const data = JSON.parse(source.slice(start, end + 1));
    const chapters = Array.isArray(data.chapters) ? data.chapters : [];
    const photos = chapters.reduce((total, chapter) => total + (Array.isArray(chapter.photos) ? chapter.photos.length : 0), 0);
    // The stack on the home page follows edits to the real archive.
    const prints = [data.meta?.cover, ...['departures', 'evening-glow', 'winter-birds', 'ginkgo-eaves']
      .map(id => chapters.find(c => c.id === id)?.photos?.[0]), ...chapters.map(c => c.photos?.[0])]
      .filter(photo => photo?.src && photo.src.startsWith('/img/'))
      .filter((photo, index, all) => all.findIndex(p => p.src === photo.src) === index)
      .slice(0,5).map(p => ({ title:p.title, src:p.thumb?.startsWith('/img/') ? p.thumb : p.src }));
    return { chapters: chapters.length, photos, prints };
  } catch (error) {
    hexo.log.warn('[yearbook-stats] 读取年鉴数据失败，首页入口使用备用数字：' + error.message);
    return { chapters: 22, photos: 42 };
  }
}

hexo.extend.helper.register('yearbook_stats', readYearbookStats);
