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
    return { chapters: chapters.length, photos };
  } catch (error) {
    hexo.log.warn('[yearbook-stats] 读取年鉴数据失败，首页入口使用备用数字：' + error.message);
    return { chapters: 22, photos: 42 };
  }
}

hexo.extend.helper.register('yearbook_stats', readYearbookStats);
