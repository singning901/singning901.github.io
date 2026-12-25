/**
 * 留白 · 网站管理程序（后端）
 *
 * 一个程序管全部：写文章 / 换图片 / 改首页 / 本地预览 / 构建 / 部署 / 回滚。
 * 只在 127.0.0.1 监听；EXIF 读取使用 exifr，图片清理使用本机 Pillow。
 * 启动：双击根目录的「网站管理.cmd」
 *
 * ── 部署策略（保守）────────────────────────────────────────────────────
 *  1. 部署仓独立放在 .deploy/，不放在 public/ —— hexo clean 不会再把它删掉，
 *     于是 git 历史连续，**不需要 push -f**。
 *  2. 推之前自动把线上 main 打一个 backup-<时间戳> 标签并推到远端。
 *  3. 推之前把 public/ 快照到 .backups/，只保留最近 5 份。
 *  4. 推之前做本地预检：关键文件必须存在。
 *  5. 推送用普通 push。被拒绝就停手报告，**绝不强推**。
 *  6. 推完回读线上，验证关键标记；失败会给出回滚命令。
 *  7. 任何时候可以一键回滚到任意一个备份标签。
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createYearbookStore } from './yearbook-store.mjs';
import { readPhotoMetadata, writeSanitizedPhoto } from './photo-metadata.mjs';
import { randomUUID } from 'node:crypto';
import { homeSettings } from './home-settings.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT       = path.resolve(__dirname, '..');
const POSTS      = path.join(ROOT, 'source', '_posts');
const IMG        = path.join(ROOT, 'source', 'img');
const yearbook   = createYearbookStore(path.join(ROOT, 'source', 'yearbook'));
const THEME_CFG  = path.join(ROOT, 'themes', 'liubai', '_config.yml');
const PUBLIC     = path.join(ROOT, 'public');
const TRASH      = path.join(ROOT, '.trash');
const DEPLOY_DIR = path.join(ROOT, '.deploy');      // 常驻部署仓（含 .git）
const BACKUPS    = path.join(ROOT, '.backups');     // public 快照
const PORT       = Number(process.env.ADMIN_PORT || 4200);
const PREVIEW_PORT = Number(process.env.PREVIEW_PORT || 4000);
const LIVE       = 'https://singning901.github.io/';
const REPO       = 'https://github.com/singning901/singning901.github.io.git';
const GIT_DIR    = 'C:\\Users\\singning\\tools\\PortableGit\\cmd';   // PATH 上没有 git 时用
const KEEP_SNAPSHOTS = 5;

/* 线上必须存在的文件；预检不过就不推 */
const REQUIRED = ['index.html', 'css/liubai.css', 'js/liubai.js', 'legacy/index.html', 'site-release.json',
  'js/miniatures.js', 'yearbook/index.html', 'yearbook/assets/js/yearbook-reel.js',
  ...['city','camera','plant','writer'].map(name => 'img/miniatures/' + name + '.bin')];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
};

const send = (res, code, body, type = 'application/json; charset=utf-8') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
};
const json = (res, code, obj) => send(res, code, JSON.stringify(obj));
const readBody = (req, limit = 60 * 1024 * 1024) => new Promise((resolve, reject) => {
  const chunks = []; let size = 0;
  req.on('data', (c) => {
    size += c.length;
    if (size > limit) { reject(new Error('body too large')); req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => resolve(Buffer.concat(chunks)));
  req.on('error', reject);
});

/** 安全读取 JSON 请求体。
    原来 10 处写的都是 JSON.parse((await readBody(req)).toString('utf8')) ——
    收到空 body 或坏 JSON 时会抛异常，走全局兜底变成 HTTP 500。
    这属于调用方错误，应该是 400。空 body 视作 {}（很多接口本来就是空调用）。 */
async function readJson(req) {
  try {
    const raw = (await readBody(req)).toString('utf8').trim();
    if (!raw) return {};
    return JSON.parse(raw);
  } catch (e) {
    return null;                     /* null 表示格式错误 */
  }
}

const HOST_ENV = () => ({ ...process.env, PATH: GIT_DIR + ';' + (process.env.PATH || '') });

/* 图片实体目录（源文件所在），压缩在这里落地 */
const IMG_DIR = path.join(ROOT, 'source', 'img');

/* ── 图片压缩（WebP）───────────────────────────────────────────────────────
   用 Pillow 转 WebP。Python 按这个顺序找：
     1. 环境变量 DSH_PYTHON
     2. PATH 里的 python / python3
     3. 本机 DSH 运行时自带的 python（这台机器的实际情况）
   找不到就明确报错，不静默失败。 */
const PY_CANDIDATES = [
  process.env.DSH_PYTHON,
  'python',
  'python3',
  path.join(process.env.USERPROFILE || '', '.dsh', 'dsh-runtimes',
            'dsh-primary-runtime', 'dependencies', 'python', 'python.exe'),
].filter(Boolean);

let PY_BIN = null;
function findPython() {
  if (PY_BIN) return PY_BIN;
  for (const c of PY_CANDIDATES) {
    try {
      const r = spawnSync(c, ['-c', 'import PIL;print(PIL.__version__)'], { env: HOST_ENV(), timeout: 20000 });
      if (r.status === 0) { PY_BIN = c; return c; }
    } catch (e) { /* 试下一个 */ }
  }
  return null;
}

const WEBP_SCRIPT = `
import sys, os
from PIL import Image
src, dst, maxw, q = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
before = os.path.getsize(src)
im = Image.open(src)
w, h = im.size
if im.mode in ('RGBA','LA','P'):
    im = im.convert('RGBA')
    bg = Image.new('RGB', im.size, (250,247,241))
    bg.paste(im, mask=im.split()[-1]); im = bg
else:
    im = im.convert('RGB')
if w > maxw:
    im = im.resize((maxw, int(h*maxw/w)), Image.LANCZOS)
im.save(dst, 'WEBP', quality=q, method=6)
after = os.path.getsize(dst)
print('%d %d %d %d' % (before, after, im.size[0], im.size[1]))
`;

/* 视频 → 动图 WebP：OpenCV 解帧，Pillow 合成。
   注意：**视频转 WebP 通常会让文件变大** —— WebP 动图用的是帧内/帧间压缩但远不如
   H.264/VP9。真要减体积，正确方向是 GIF → mp4/webm（见 GIF 那一档）。
   这个功能的意义是**统一格式**（一张 .webp 静态图、动图、视频通吃），不是省空间。 */
const VIDEO_SCRIPT = `
import sys, os
import cv2
from PIL import Image

src, dst, maxw, q = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
before = os.path.getsize(src)

cap = cv2.VideoCapture(src)
if not cap.isOpened():
    print('无法打开视频', file=sys.stderr); sys.exit(1)

fps = cap.get(cv2.CAP_PROP_FPS) or 15.0
if fps <= 0 or fps > 120: fps = 15.0
step = max(1, int(round(fps / 12.0)))      # 抽到约 12fps，动图不需要满帧
frames, i = [], 0
W = H = 0
while True:
    ok, fr = cap.read()
    if not ok: break
    if i % step == 0:
        h0, w0 = fr.shape[:2]
        if w0 > maxw:
            s = maxw / float(w0)
            fr = cv2.resize(fr, (maxw, int(h0*s)), interpolation=cv2.INTER_AREA)
        rgb = cv2.cvtColor(fr, cv2.COLOR_BGR2RGB)
        frames.append(Image.fromarray(rgb))
        W, H = frames[-1].size
    i += 1
cap.release()

if not frames:
    print('没解出任何帧', file=sys.stderr); sys.exit(1)
# 动图 WebP 很吃体积，超过 240 帧就截断（约 20 秒 @12fps）
if len(frames) > 240: frames = frames[:240]

dur = int(1000.0 / 12.0)
frames[0].save(dst, 'WEBP', save_all=True, append_images=frames[1:],
               duration=dur, loop=0, quality=q, method=5)
after = os.path.getsize(dst)
print('%d %d %d %d' % (before, after, W, H))
`;

/** 把 source/img/<name> 压成同名 .webp。返回压缩前后的大小。
 *  图片走 Pillow，视频（mp4/webm/mov）走 cv2 解帧 + Pillow 写动图 WebP。 */
function compressToWebp(name, { maxw = 2560, quality = 84 } = {}) {
  const py = findPython();
  if (!py) return { ok: false, error: '找不到可用的 Python + Pillow，无法压缩' };
  const src = path.join(IMG_DIR, name);
  if (!fs.existsSync(src)) return { ok: false, error: '图片不存在：' + name };
  const isVideo = /\.(mp4|webm|mov|m4v|avi|mkv)$/i.test(name);
  const base = name.replace(/\.[^.]+$/, '');
  const dst = path.join(IMG_DIR, base + '.webp');
  if (path.resolve(src) === path.resolve(dst)) {
    return { ok: false, error: '它已经是 WebP 了' };
  }
  const scriptFile = path.join(os.tmpdir(), isVideo ? 'liubai-vid2webp.py' : 'liubai-webp.py');
  fs.writeFileSync(scriptFile, isVideo ? VIDEO_SCRIPT : WEBP_SCRIPT, 'utf8');
  // 视频要解码全部帧，给足时间
  const timeout = isVideo ? 900000 : 180000;
  const args = isVideo
    ? [scriptFile, src, dst, String(maxw), String(quality)]
    : [scriptFile, src, dst, String(maxw), String(quality)];
  const r = spawnSync(py, args, { env: HOST_ENV(), timeout, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  if (r.status !== 0) {
    return { ok: false, error: '压缩失败：' + String(r.stderr || '').trim().slice(0, 300) };
  }
  const [before, after, w, h] = String(r.stdout).trim().split(/\s+/).map(Number);
  return { ok: true, file: base + '.webp', before, after, w, h, video: isVideo,
           saved: before > 0 ? Math.round((1 - after / before) * 100) : 0 };
}

/** 跑一条命令，把输出喂给 log 回调 */
function run(cmd, args, { cwd = ROOT, optional = false, log } = {}) {
  return new Promise((resolve) => {
    log && log('$ ' + cmd.split('\\').pop() + ' ' + args.join(' '));
    const p = spawn(cmd, args, { cwd, env: HOST_ENV(), shell: false });
    const pipe = (b) => {
      const s = b.toString('utf8').replace(/\r/g, '');
      if (s.trim() && log) log(s.trimEnd());
    };
    p.stdout.on('data', pipe);
    p.stderr.on('data', pipe);
    p.on('error', (e) => { log && log('ERR ' + e.message); resolve({ code: -1, ok: false }); });
    p.on('close', (code) => resolve({ code, ok: code === 0 || optional }));
  });
}

/* ── 目录同步：把 src 的内容镜像到 dst，保留 dst/.git ─────────────────── */
async function mirror(src, dst, exclude = ['.git']) {
  await fsp.mkdir(dst, { recursive: true });
  const seen = new Set();
  async function walk(dir, rel) {
    for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (exclude.includes(r.split('/')[0])) continue;
      const s = path.join(dir, e.name), d = path.join(dst, r);
      if (e.isDirectory()) { await fsp.mkdir(d, { recursive: true }); await walk(s, r); }
      else { await fsp.mkdir(path.dirname(d), { recursive: true }); await fsp.copyFile(s, d); seen.add(r); }
    }
  }
  await walk(src, '');
  // 删掉 dst 里 src 已经没有的（.git 除外）
  async function prune(dir, rel) {
    for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (exclude.includes(r.split('/')[0])) continue;
      const d = path.join(dir, e.name);
      if (e.isDirectory()) { await prune(d, r); if (!(await fsp.readdir(d)).length) await fsp.rmdir(d); }
      else if (!seen.has(r)) await fsp.unlink(d);
    }
  }
  await prune(dst, '');
}

/** public 快照，只留最近 N 份 */
async function snapshot() {
  await fsp.mkdir(BACKUPS, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dst = path.join(BACKUPS, 'public-' + stamp);
  await mirror(PUBLIC, dst, []);
  const all = (await fsp.readdir(BACKUPS)).filter((f) => f.startsWith('public-')).sort();
  for (const old of all.slice(0, Math.max(0, all.length - KEEP_SNAPSHOTS))) {
    await fsp.rm(path.join(BACKUPS, old), { recursive: true, force: true });
  }
  return 'public-' + stamp;
}

/* ── 任务队列 ─────────────────────────────────────────────────────────── */
const jobs = new Map();
let currentJob = null;
let previewProc = null;
async function previewReady() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${PREVIEW_PORT}/yearbook/`, {
        signal: AbortSignal.timeout(500), cache: 'no-store',
      });
      if (response.ok) return true;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

async function syncSurge(log) {
  // Surge writes a CNAME. Never let it change the GitHub Pages domain.
  const host = 'singning901.surge.sh';
  const dir = path.join(ROOT, '.tools', 'surge-site');
  const cli = path.join(ROOT, 'node_modules', 'surge', 'bin', 'surge');
  async function version() {
    try {
      const r = await fetch('https://' + host + '/site-release.json?t=' + Date.now(),
        {signal:AbortSignal.timeout(12000)});
      return r.ok && (await r.json()).version;
    } catch { return ''; }
  }
  try {
    const file = path.join(DEPLOY_DIR, 'site-release.json');
    const want = fs.existsSync(file) && JSON.parse(await fsp.readFile(file,'utf8')).version;
    if (want && await version() === want) { log('✓ Surge 已是当前版本'); return; }
    log('正在同步到 https://' + host + '/');
    await mirror(DEPLOY_DIR, dir, ['.git','CNAME']);
    const ok = await new Promise(resolve => {
      const proc = spawn(process.execPath, [cli, dir, host],
        {cwd:ROOT, windowsHide:true, stdio:'ignore', timeout:300000});
      proc.once('error', () => resolve(false));
      proc.once('close', code => resolve(code === 0));
    });
    if (!ok) throw Error('上传失败，请检查 Surge 登录和网络');
    if (want && await version() !== want) throw Error('上传完成，暂未核实版本');
    log('✓ Surge 镜像已更新');
  } catch (error) {
    log('⚠ GitHub 已推送，Surge 同步异常。' + error.message + '。可再次点构建并发布重试。');
  }
}
function startJob(action, payload = {}) {
  if (currentJob && currentJob.status === 'running') {
    return { ok: false, error: '已有任务在跑：' + currentJob.action };
  }
  const id = 'job-' + Date.now();
  const job = { id, action, status: 'running', log: [], startedAt: new Date().toISOString() };
  jobs.set(id, job);
  currentJob = job;
  const log = (s) => job.log.push(s);
  const hexo = path.join(ROOT, 'node_modules', 'hexo', 'bin', 'hexo');
  const node = process.execPath;

  (async () => {
    /* ── 构建 ── */
    if (action === 'build' || action === 'publish') {
      await run(node, [hexo, 'clean'], { log });
      const g = await run(node, [hexo, 'generate'], { log });
      if (!g.ok) { job.status = 'failed'; log('✗ 构建失败，已中止'); return; }
    }

    /* ── 本地预检 ── */
    if (action === 'publish') {
      log('');
      log('— 本地预检 —');
      const missing = REQUIRED.filter((f) => !fs.existsSync(path.join(PUBLIC, f)));
      if (missing.length) {
        job.status = 'failed';
        log('✗ 缺少关键文件：' + missing.join(', '));
        log('  预检不过，已中止。线上没有被改动。');
        return;
      }
      log('✓ 关键文件齐全（' + REQUIRED.join(' / ') + '）');

      /* 快照 public */
      const snap = await snapshot();
      log('✓ 已快照 public/ → .backups/' + snap);

      /* 准备部署仓：首次从远端 main 克隆，让历史连续，之后就不需要强推 */
      if (!fs.existsSync(path.join(DEPLOY_DIR, '.git'))) {
        log('');
        log('— 首次准备部署仓 .deploy/ —');
        await fsp.mkdir(DEPLOY_DIR, { recursive: true });
        const c = await run('git', ['clone', '--branch', 'main', '--single-branch', REPO, DEPLOY_DIR], { log, optional: true });
        if (!c.ok) {
          log('  克隆失败或分支为空，改为就地初始化');
          await run('git', ['init', '-q'], { cwd: DEPLOY_DIR, log });
          await run('git', ['checkout', '-q', '-B', 'main'], { cwd: DEPLOY_DIR, log });
          await run('git', ['remote', 'add', 'origin', REPO], { cwd: DEPLOY_DIR, log });
        }
      }

      /* 备份线上 main 为一个标签 */
      log('');
      log('— 备份线上版本 —');
      await run('git', ['fetch', 'origin', 'main', '--tags'], { cwd: DEPLOY_DIR, log, optional: true });
      const tag = 'backup-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 16);
      const t = await run('git', ['tag', '-f', tag, 'origin/main'], { cwd: DEPLOY_DIR, log, optional: true });
      let remoteBackedUp = false;
      if (t.ok) {
        /* ★ 这里必须看 push 的返回。原来无论 push 成没成都打印「✓ 已存为标签」，
           代理断掉时就会谎报「远端有备份」—— 真出事想回滚才发现远端根本没有。
           本地标签本身是有的，区别在于**远端**有没有。 */
        const pt = await run('git', ['push', 'origin', tag, '--force'], { cwd: DEPLOY_DIR, log, optional: true });
        remoteBackedUp = !!pt.ok;
        if (remoteBackedUp) {
          log('✓ 线上当前版本已存为标签 ' + tag + '（本地 + 远端）');
        } else {
          log('⚠ 本地标签 ' + tag + ' 已建，但**推送到远端失败**。');
          log('  远端目前没有这个备份。要回滚请用本地 .deploy/ 里的这个标签，');
          log('  或等网络恢复后手动执行：git -C .deploy push origin ' + tag);
        }
      } else {
        log('· 远端还没有 main（首次部署），跳过备份');
      }

      /* 镜像 public → .deploy */
      log('');
      log('— 同步 public/ → .deploy/ —');
      await mirror(PUBLIC, DEPLOY_DIR);
      await fsp.writeFile(path.join(DEPLOY_DIR, '.nojekyll'), '');
      await run('git', ['add', '-A'], { cwd: DEPLOY_DIR, log });

      const staged = await new Promise((r) => {
        const p = spawn('git', ['diff', '--cached', '--name-only'], { cwd: DEPLOY_DIR, env: HOST_ENV() });
        let o = ''; p.stdout.on('data', (b) => o += b); p.on('close', () => r(o.trim()));
      });

      /* ★ 关键：还要看本地是不是领先远端。
         原来只判断「工作区 vs 暂存区」有没有差别 —— 但那漏掉了一种情况：
         上一次发布 commit 成功了、push 失败了。这时工作区跟 HEAD 是干净的，
         于是这里会报「内容没有变化，无需推送」并宣告成功，
         而那个提交永远留在本地推不出去，再点多少次发布都没用。

         所以补一个 origin/main..HEAD 的领先计数，>0 就必须推。 */
      const ahead = await new Promise((r) => {
        const p = spawn('git', ['rev-list', '--count', 'origin/main..HEAD'], { cwd: DEPLOY_DIR, env: HOST_ENV() });
        let o = ''; p.stdout.on('data', (b) => o += b); p.on('close', () => r((o.trim() || '0')));
      });
      const pending = Number(ahead) || 0;

      if (!staged && pending === 0) {
        log('· GitHub 内容没有变化，核对 Surge 镜像');
        await syncSurge(log);
        job.status = 'done'; return;
      }
      if (!staged && pending > 0) {
        log('· 工作区无变化，但本地有 ' + pending + ' 个提交还没推上去 —— 补推。');
      }

      /* 只有暂存区真有东西才提交。
         补推场景（staged 为空、pending > 0）没有可提交的内容，
         直接 commit 会以 "nothing to commit" 报错而中断。 */
      if (staged) {
        await run('git', ['-c', 'user.name=singning901',
                          '-c', 'user.email=singning901@users.noreply.github.com',
                          'commit', '-q', '-m', 'deploy: ' + new Date().toISOString().slice(0, 16)],
                  { cwd: DEPLOY_DIR, log });
      }

      /* 普通 push —— 被拒绝就停手，绝不强推 */
      log('');
      log('— 推送到 GitHub（普通 push，不用 -f）—');
      /* ★ 代理是这里最容易翻车的点。
         git 配了 http.https://github.com.proxy = http://127.0.0.1:7897，
         代理一没开，git 会硬走它然后直接失败 —— 而实测**直连 GitHub 是通的**。
         所以第一次失败后，自动用 -c 把代理清掉再推一次。
         这样代理开着、没开都能发出去。 */
      let pushed = await run('git', ['push', 'origin', 'main'], { cwd: DEPLOY_DIR, log });
      let viaProxy = true;
      if (!pushed.ok) {
        const raw = String(pushed.out || '') + String(pushed.err || '');
        if (/proxy|Failed to connect|Could not resolve/i.test(raw)) {
          log('');
          log('· 走代理不成（多半是 7897 没开），改用直连重试…');
          pushed = await run('git', ['-c', 'http.https://github.com.proxy=',
                                     '-c', 'https.proxy=',
                                     'push', 'origin', 'main'], { cwd: DEPLOY_DIR, log });
          viaProxy = false;
          if (pushed.ok) log('✓ 直连推送成功');
        }
      }
      if (!pushed.ok) {
        job.status = 'failed';
        log('');
        /* 分类报错。原来不管什么原因都写"远端有新提交"—— 但最常见的失败
           其实是代理没开（Failed to connect to github.com:443 over proxy），
           跟远端有没有新提交毫无关系。报错指错方向会让人白折腾。 */
        const out = String(pushed.out || '') + String(pushed.err || '');
        const netFail = /Failed to connect|Could not resolve host|Connection (timed out|refused)|Network is unreachable|proxy/i.test(out);
        if (netFail) {
          log('✗ 推不上去：连不上 GitHub（多半是代理没开）。');
          log('  实测报错：' + (out.split('\n').find(function (l) { return /fatal|error/i.test(l); }) || '').trim());
          log('  按保守策略这里停手，没有强推。线上仍是原来的版本。');
          log('  → 先把代理（Clash / 7897）打开，再点一次发布即可。');
        } else {
          log('✗ 推送被拒绝（远端有新提交）。');
          log('  按保守策略这里停手，没有强推。线上仍是原来的版本。');
          log('  想覆盖远端的话，先跑一次「同步远端」再重试。');
        }
        return;
      }

      await syncSurge(log);
      // A single CSS stamp misses changes to photos, layouts and scripts.
      log('');
      log('— 回读线上验证（最多等 3 分钟）—');
      const wantHash = JSON.parse(await fsp.readFile(path.join(DEPLOY_DIR, 'site-release.json'), 'utf8')).version;
      log('  本次站点版本 ' + wantHash);

      let ok = false;
      for (let i = 1; i <= 18; i++) {
        await new Promise((r) => setTimeout(r, 10000));
        try {
          const r = await fetch(LIVE + '?t=' + Date.now());
          const html = await r.text();
          const sane = html.includes('data-daypart') && html.includes('href="/legacy/"');
          const meta = await fetch(LIVE + 'site-release.json?t=' + Date.now());
          const liveHash = meta.ok ? (await meta.json()).version : '';
          const hit = !!wantHash && liveHash === wantHash;
          log('  第 ' + i + ' 次：HTTP ' + r.status +
              ' · 线上戳 ' + (liveHash || '(无)') +
              (hit ? ' · 已是这一版' : ' · CDN 还没刷新'));
          if (r.ok && sane && hit) { ok = true; break; }
        } catch (e) { log('  第 ' + i + ' 次：' + e.message); }
      }
      if (ok) {
        job.status = 'done';
        log('');
        log('✓ 已发布并验证通过：' + LIVE);
      } else {
        job.status = 'failed';
        log('');
        log('✗ 推送成功，但线上还没读到这一版（GitHub Pages 可能仍在构建）。');
        log('  线上不是坏的，只是还停在上一版；稍后用浏览器强刷确认即可。');
      }
      return;
    }

    /* ── 只构建 ── */
    job.status = 'done';
    log('✓ 构建完成（public/），线上未改动');
  })().catch((e) => { job.status = 'failed'; log('ERR ' + e.message); });

  return { ok: true, id };
}

/* ── 回滚 ─────────────────────────────────────────────────────────────── */
function startRollback(tag) {
  if (currentJob && currentJob.status === 'running') return { ok: false, error: '已有任务在跑' };
  const id = 'job-' + Date.now();
  const job = { id, action: 'rollback → ' + tag, status: 'running', log: [] };
  jobs.set(id, job); currentJob = job;
  const log = (s) => job.log.push(s);
  (async () => {
    log('— 回滚到 ' + tag + ' —');
    if (!fs.existsSync(path.join(DEPLOY_DIR, '.git'))) {
      await run('git', ['clone', '--branch', 'main', '--single-branch', REPO, DEPLOY_DIR], { log });
    }
    await run('git', ['fetch', 'origin', '--tags', '--force'], { cwd: DEPLOY_DIR, log });
    const r = await run('git', ['checkout', '-q', '--force', tag], { cwd: DEPLOY_DIR, log });
    if (!r.ok) { job.status = 'failed'; log('✗ 找不到标签 ' + tag); return; }
    await run('git', ['checkout', '-q', '-B', 'main'], { cwd: DEPLOY_DIR, log });
    const p = await run('git', ['push', 'origin', 'main'], { cwd: DEPLOY_DIR, log });
    if (!p.ok) { job.status = 'failed'; log('✗ 推送失败'); return; }
    await syncSurge(log);
    job.status = 'done';
    log('✓ 已回滚到 ' + tag + '，约 1–2 分钟生效');
  })().catch((e) => { job.status = 'failed'; log('ERR ' + e.message); });
  return { ok: true, id };
}

/* ── 工具 ─────────────────────────────────────────────────────────────── */
const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim();

async function listPosts() {
  const out = [];
  if (!fs.existsSync(POSTS)) return out;
  for (const f of await fsp.readdir(POSTS)) {
    if (!f.endsWith('.md')) continue;
    const full = path.join(POSTS, f);
    const txt = await fsp.readFile(full, 'utf8');
    const title = (txt.match(/^title:\s*(.*)$/m) || [, f.replace(/\.md$/, '')])[1].trim().replace(/^["']|["']$/g, '');
    const date  = (txt.match(/^date:\s*(.*)$/m) || [, ''])[1].trim();
    const st    = await fsp.stat(full);
    out.push({ file: f, title, date, mtime: st.mtimeMs, size: st.size });
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

async function listImages() {
  if (!fs.existsSync(IMG)) return [];
  const out = [];
  for (const f of await fsp.readdir(IMG)) {
    const st = await fsp.stat(path.join(IMG, f));
    if (st.isFile()) out.push({ name: f, size: st.size, mtime: st.mtimeMs });
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

async function listBackups() {
  const out = [];
  if (fs.existsSync(DEPLOY_DIR + '\\.git')) {
    const r = await new Promise((res) => {
      const p = spawn('git', ['tag', '-l', 'backup-*', '--sort=-creatordate'], { cwd: DEPLOY_DIR, env: HOST_ENV() });
      let o = ''; p.stdout.on('data', (b) => o += b); p.on('close', () => res(o));
    });
    r.split('\n').map((s) => s.trim()).filter(Boolean).forEach((t) => out.push({ type: 'tag', name: t }));
  }
  if (fs.existsSync(BACKUPS)) {
    for (const d of (await fsp.readdir(BACKUPS)).filter((f) => f.startsWith('public-')).sort().reverse()) {
      out.push({ type: 'snapshot', name: d });
    }
  }
  return out;
}

/** 给备份版本改名，方便回档时认得出（例如 backup-2026-10-13T13-33 → v2-方形标识别）。
 *  type=tag      → git tag 重命名，并把新名推到远端、删掉远端旧名
 *  type=snapshot → .backups/ 下的目录重命名
 *  只允许改 backup-* / public-* 前缀的，避免误伤。 */
async function renameVersion(type, from, to) {
  const safe = String(to || '').trim();
  if (!/^[\w\u4e00-\u9fa5.\-]{1,60}$/.test(safe)) {
    return { ok: false, error: '名字只能用中英文、数字、点、横线，1~60 字' };
  }
  if (type === 'tag') {
    if (!/^backup-/.test(from)) return { ok: false, error: '只能重命名 backup-* 标签' };
    const suffix = from.replace(/^backup-/, '');
    const next = /^backup-/.test(safe) ? safe : 'backup-' + safe;
    if (next === from) return { ok: false, error: '新旧名字一样' };
    const exists = await new Promise((res) => {
      const p = spawn('git', ['tag', '-l', next], { cwd: DEPLOY_DIR, env: HOST_ENV() });
      let o = ''; p.stdout.on('data', (b) => o += b); p.on('close', () => res(o.trim()));
    });
    if (exists) return { ok: false, error: '已经有一个叫 ' + next + ' 的版本了' };
    const a = await run('git', ['tag', next, from], { cwd: DEPLOY_DIR });
    if (!a.ok) return { ok: false, error: '本地打标签失败' };
    await run('git', ['tag', '-d', from], { cwd: DEPLOY_DIR, optional: true });
    // 远端同步：推新名、删旧名。失败不影响本地，但要在结果里说清楚
    const push = await run('git', ['push', 'origin', next], { cwd: DEPLOY_DIR, optional: true });
    const del = await run('git', ['push', 'origin', ':refs/tags/' + from], { cwd: DEPLOY_DIR, optional: true });
    const remoteOk = push.ok && del.ok;
    return { ok: true, name: next, remoteSynced: remoteOk,
             note: remoteOk ? null : '本地已改名，但远端同步失败（检查代理后重推该标签）' };
  }
  if (type === 'snapshot') {
    if (!/^public-/.test(from)) return { ok: false, error: '只能重命名 public-* 快照' };
    const src = path.join(BACKUPS, from);
    const dst = path.join(BACKUPS, safe);
    if (!fs.existsSync(src)) return { ok: false, error: '快照不存在：' + from };
    if (fs.existsSync(dst)) return { ok: false, error: '已经有一个叫 ' + safe + ' 的快照了' };
    await fsp.rename(src, dst);
    return { ok: true, name: safe, remoteSynced: true };
  }
  return { ok: false, error: '未知类型' };
}
// Hexo caches theme.yml at startup. Serialize edits and wait for the file lock to be released.
let previewQueue = Promise.resolve();
function exclusive(task) {
  const result = previewQueue.then(task);
  previewQueue = result.catch(() => {});
  return result;
}
async function stopPreview() {
  if (!previewProc) return;
  const child = previewProc;
  const stopped = new Promise(resolve => child.once('exit', resolve));
  if (!child.kill()) throw Error('预览进程没有停止，请重试。');
  await stopped;
}
async function startPreview() {
  if (!previewProc) {
    const hexo = path.join(ROOT, 'node_modules', 'hexo', 'bin', 'hexo');
    const child = spawn(process.execPath, [hexo, 'server', '--port', String(PREVIEW_PORT)],
                        { cwd: ROOT, env: HOST_ENV(), stdio: 'ignore' });
    previewProc = child;
    child.once('exit', () => { if (previewProc === child) previewProc = null; });
  }
  return previewReady();
}
async function editTheme(write) {
  const running = !!previewProc;
  if (running) await stopPreview();
  try {
    return await write();
  } finally {
    if (running && !await startPreview()) throw Error('已尝试保存，预览未能重启，请重新载入配置并检查预览。');
  }
}
async function saveHome(changes) {
  const source = await fsp.readFile(THEME_CFG, 'utf8');
  const {text} = homeSettings(source, changes);
  if (source === text) return;
  await editTheme(async () => {
    const tmp = THEME_CFG + '-' + randomUUID() + '.tmp';
    try {
      await fsp.writeFile(tmp, text, 'utf8');
      await fsp.rename(tmp, THEME_CFG);
    } finally {
      await fsp.rm(tmp, {force:true});
    }
  });
}

/* ── 首页卡片的读写 ───────────────────────────────────────────────────────
   不引 YAML 库：这个段的结构是我们自己定的（固定五个字段、固定缩进），
   定向处理比通用解析更可控，也不会把注释和格式搅乱。 */
function parseCards(yml) {
  const m = yml.match(/^cards:[\s\S]*?(?=^\S)/m);
  if (!m) return null;
  const block = m[0];
  const g = (k) => {
    const r = block.match(new RegExp('^  ' + k + ':\\s*(.*)$', 'm'));
    return r ? r[1].trim().replace(/^["']|["']$/g, '') : '';
  };
  const items = [];
  let cur = null;
  for (const line of block.split('\n')) {
    const mi = line.match(/^    - (\w+):\s*(.*)$/);
    if (mi) { cur = {}; cur[mi[1]] = mi[2].trim(); items.push(cur); continue; }
    const mf = line.match(/^      (\w+):\s*(.*)$/);
    if (mf && cur) cur[mf[1]] = mf[2].trim();
  }
  return { enable: g('enable') !== 'false', title: g('title'), subtitle: g('subtitle'), items };
}

const yamlVal = (s) => {
  s = String(s == null ? '' : s);
  const needQuote = s === '' || /:\s/.test(s) || /\s#/.test(s) ||
                    /^[-?*&!|>%@`"'\[\]{},\s]/.test(s);
  return needQuote ? JSON.stringify(s) : s;
};

function genCards(c) {
  const L = ['cards:',
    '  enable: ' + (c.enable === false ? 'false' : 'true'),
    '  title: ' + yamlVal(c.title),
    '  subtitle: ' + yamlVal(c.subtitle),
    '  items:'];
  for (const it of (c.items || [])) {
    L.push('    - name: ' + yamlVal(it.name));
    L.push('      desc: ' + yamlVal(it.desc));
    L.push('      url: ' + yamlVal(it.url));
    L.push('      img: ' + yamlVal(it.img));
    L.push('      tag: ' + yamlVal(it.tag));
  }
  return L.join('\n');
}

async function writeCards(c) {
  const yml = await fsp.readFile(THEME_CFG, 'utf8');
  const m = yml.match(/^cards:[\s\S]*?(?=^\S)/m);
  if (!m) return { ok: false, error: '没找到 cards: 段' };
  if (!Array.isArray(c.items) || !c.items.length) return { ok: false, error: '至少保留一张卡片' };
  for (const it of c.items) {
    if (!String(it.name || '').trim()) return { ok: false, error: '每张卡片都要有标题' };
  }
  await fsp.writeFile(THEME_CFG, yml.replace(m[0], genCards(c) + '\n\n'), 'utf8');
  return { ok: true };
}

/* ── 路由 ─────────────────────────────────────────────────────────────── */
// Compare only these two public hosts. Never accept arbitrary URLs from the UI.
async function mirrorStatus() {
  const stamp = '?check=' + Date.now();
  const read = async base => {
    const get = async file => {
      const r = await fetch(base + file + stamp, {redirect:'error', signal:AbortSignal.timeout(12000)});
      if (file === 'site-release.json' && r.status === 404) return '';
      if (!r.ok) throw Error('HTTP ' + r.status);
      return (await r.text()).replaceAll('\r','');
    };
    const [meta, ...pages] = await Promise.all(['site-release.json','','yearbook/','n1000/'].map(get));
    if (!pages.every(p => /<html\b/i.test(p))) throw Error('网页内容不完整');
    const version = meta && JSON.parse(meta).version;
    if (meta && !/^[a-f0-9]{24}$/.test(version)) throw Error('版本号无效');
    return {version, pages};
  };
  const cached = () => {
    const show = file => spawnSync('git',['show','origin/main:'+file], {
      cwd:DEPLOY_DIR,env:HOST_ENV(),encoding:'utf8',windowsHide:true,timeout:3000
    });
    const meta = show('site-release.json');
    const pages = ['index.html','yearbook/index.html','n1000/index.html'].map(file => {
      const snapshot = show(file);
      if (snapshot.status !== 0) throw Error('本地无发布记录');
      return snapshot.stdout.replaceAll('\r','');
    });
    return {local:true,version:meta.status === 0 ? JSON.parse(meta.stdout).version : '',pages};
  };
  const [git, copy] = await Promise.all([read(LIVE).catch(cached),read('https://singning901.onrender.com/')]);
  const match = git.version === copy.version && git.pages.every((page,i) => page === copy.pages[i]);
  if (git.local) return {match, message:'GitHub 暂不可达，镜像与本机记录的 origin/main '
    + (match ? '一致' : '不一致') + (git.version ? ' · '+git.version : '（核对了主页、年鉴和样机）')};
  return {match, message: !match ? '两个站点内容不同，请留意部署进度。'
    : git.version ? '镜像与主站版本一致 · ' + git.version : '主页、年鉴和样机内容一致，当前线上版尚无全站版本号。'};
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = decodeURIComponent(u.pathname);
  try {
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      return send(res, 200, await fsp.readFile(path.join(__dirname, 'ui.html')), MIME['.html']);
    }
    if (req.method === 'GET' && p === '/ui/yearbook-editor.js') {
      return send(res, 200, await fsp.readFile(path.join(__dirname, 'yearbook-editor.js')), MIME['.js']);
    }
    if (p === '/api/yearbook' && (req.method === 'GET' || req.method === 'PUT')) {
      try {
        if (req.method === 'GET') {
          return json(res, 200, { ok: true, ...await yearbook.read(), previewPort: PREVIEW_PORT });
        }
        if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
          return json(res, 415, { ok: false, error: '年鉴保存请求必须使用 JSON。' });
        }
        const payload = await readJson(req);
        if (!payload) return json(res, 400, { ok: false, error: '无法读取年鉴请求。' });
        return json(res, 200, { ok: true, ...await yearbook.save(payload.data, payload.revision) });
      } catch (error) {
        const status = error.status || (error.code === 'ENOENT' ? 404 : 500);
        const message = error.code === 'ENOENT' ? '找不到年鉴页面或数据文件。' : error.message;
        return json(res, status, { ok: false, error: message });
      }
    }
    if (req.method === 'GET' && p.startsWith('/img/')) {
      const f = path.join(IMG, path.basename(p.slice(5)));
      if (!fs.existsSync(f)) return send(res, 404, 'not found', 'text/plain');
      return send(res, 200, await fsp.readFile(f), MIME[path.extname(f).toLowerCase()] || 'application/octet-stream');
    }

    if (req.method === 'GET' && p === '/api/mirror') {
      try { return json(res,200,await mirrorStatus()); }
      catch { return json(res,502,{match:false,message:'无法读取主站或镜像，请检查网络和部署状态。'}); }
    }
    if (req.method === 'GET' && p === '/api/state') {
      const yml = await fsp.readFile(THEME_CFG, 'utf8');
      const { hero } = homeSettings(yml);
      return json(res, 200, {
        root: ROOT,
        posts: await listPosts(),
        images: await listImages(),
        backups: await listBackups(),
        hero,
        preview: { running: !!previewProc, port: PREVIEW_PORT },
        deploy: { gitReady: fs.existsSync(path.join(DEPLOY_DIR, '.git')), live: LIVE },
        job: currentJob ? { id: currentJob.id, action: currentJob.action, status: currentJob.status } : null,
      });
    }

    if (req.method === 'GET' && p === '/api/job') {
      const id = u.searchParams.get('id');
      const job = id ? jobs.get(id) : currentJob;
      if (!job) return json(res, 200, { status: 'idle', log: [] });
      return json(res, 200, { id: job.id, action: job.action, status: job.status, log: job.log });
    }

    /* 本地预览：启停 hexo server */
    if (req.method === 'POST' && p === '/api/preview') {
      const b = (await readJson(req)) || {};   /* 坏 JSON 当空对象，后面自然走 400 */
      if (b.action === 'stop') {
        await exclusive(stopPreview);
        return json(res, 200, { ok: true, running: false, port: PREVIEW_PORT });
      }
      const ready = await exclusive(startPreview);
      return json(res, ready ? 200 : 503, { ok: ready, running: ready, port: PREVIEW_PORT,
        error: ready ? undefined : `预览服务器没有在 ${PREVIEW_PORT} 端口准备就绪。` });
    }

    if (req.method === 'POST' && p === '/api/job') {
      const b = (await readJson(req)) || {};   /* 坏 JSON 当空对象，后面自然走 400 */
      if (b.action !== 'build' && b.action !== 'publish') return json(res, 400, { ok: false, error: '未知动作' });
      return json(res, 200, startJob(b.action));
    }
    if (req.method === 'POST' && p === '/api/rollback') {
      const b = (await readJson(req)) || {};   /* 坏 JSON 当空对象，后面自然走 400 */
      if (!/^backup-/.test(b.tag || '')) return json(res, 400, { ok: false, error: '标签名不合法' });
      return json(res, 200, startRollback(b.tag));
    }

    if (req.method === 'POST' && p === '/api/rename-version') {
      const b = (await readJson(req)) || {};   /* 坏 JSON 当空对象，后面自然走 400 */
      try {
        return json(res, 200, await renameVersion(b.type, b.from, b.to));
      } catch (e) {
        return json(res, 500, { ok: false, error: e.message });
      }
    }

    if (req.method === 'POST' && p === '/api/post') {
      const b = (await readJson(req)) || {};   /* 坏 JSON 当空对象，后面自然走 400 */
      const title = safeName(b.title);
      if (!title) return json(res, 400, { ok: false, error: '标题不能为空' });
      const file = title + '.md';
      const d = b.date ? new Date(b.date) : new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      const tags = (b.tags || '').split(/[,，\s]+/).filter(Boolean);
      const cats = (b.categories || '').split(/[,，\s]+/).filter(Boolean);
      const fm = [
        '---', 'title: ' + JSON.stringify(title), 'date: ' + stamp,
        tags.length ? 'tags:\n' + tags.map((t) => '  - ' + t).join('\n') : 'tags:',
        cats.length ? 'categories:\n' + cats.map((t) => '  - ' + t).join('\n') : 'categories:',
        '---', '',
      ].join('\n');
      await fsp.mkdir(POSTS, { recursive: true });
      await fsp.writeFile(path.join(POSTS, file), fm + (b.body || ''), 'utf8');
      return json(res, 200, { ok: true, file });
    }

    if (req.method === 'POST' && p === '/api/delete-post') {
      const b = (await readJson(req)) || {};   /* 坏 JSON 当空对象，后面自然走 400 */
      if (!b.file || typeof b.file !== 'string') return json(res, 400, { ok: false, error: '缺少文件名' });
      const src = path.join(POSTS, path.basename(b.file));
      if (!fs.existsSync(src)) return json(res, 404, { ok: false, error: '文件不存在' });
      await fsp.mkdir(TRASH, { recursive: true });
      await fsp.rename(src, path.join(TRASH, Date.now() + '-' + path.basename(b.file)));
      return json(res, 200, { ok: true, note: '已移到 .trash/，没有真删' });
    }

    if (req.method === 'POST' && p === '/api/photo-metadata') {
      const bytes = await readBody(req);
      if (!bytes.length) return json(res, 400, { ok: false, error: '文件是空的' });
      return json(res, 200, { ok: true, ...await readPhotoMetadata(bytes) });
    }

    if (req.method === 'POST' && p === '/api/upload' && u.searchParams.get('yearbook') === '1') {
      const bytes = await readBody(req);
      if (!bytes.length) return json(res, 400, { ok: false, error: '文件是空的' });
      const python = findPython();
      if (!python) return json(res, 503, { ok: false, error: '找不到 Python + Pillow，无法移除原片隐私元数据。年鉴照片未上传。' });
      const metadata = await readPhotoMetadata(bytes);
      const name = `yearbook-${randomUUID()}.webp`;
      const destination = path.join(IMG, name);
      await fsp.mkdir(IMG, { recursive: true });
      try {
        const dimensions = writeSanitizedPhoto(bytes, destination, python);
        if (!metadata.exif.width) metadata.exif.width = dimensions.originalWidth;
        if (!metadata.exif.height) metadata.exif.height = dimensions.originalHeight;
        const size = (await fsp.stat(destination)).size;
        return json(res, 200, { ok: true, name, size, ...metadata, dimensions, sanitized: true });
      } catch (error) {
        await fsp.rm(destination, { force: true }).catch(() => {});
        return json(res, 400, { ok: false, error: error.message });
      }
    }

    if (req.method === 'POST' && p === '/api/upload') {
      const name = safeName(u.searchParams.get('name') || '');
      if (!name) return json(res, 400, { ok: false, error: '缺少文件名' });
      const buf = await readBody(req);
      if (!buf.length) return json(res, 400, { ok: false, error: '文件是空的' });
      await fsp.mkdir(IMG, { recursive: true });
      await fsp.writeFile(path.join(IMG, name), buf);
      // 自动压 WebP（可带 ?nowebp=1 跳过）
      let webp = null;
      const skip = u.searchParams.get('nowebp') === '1';
      if (!skip && !/\.webp$/i.test(name) && /\.(png|jpe?g|bmp|tiff?)$/i.test(name)) {
        try { webp = compressToWebp(name); } catch (e) { webp = { ok: false, error: e.message }; }
      }
      return json(res, 200, { ok: true, name, size: buf.length, webp });
    }

    if (req.method === 'POST' && p === '/api/webp') {
      const b = (await readJson(req)) || {};   /* 坏 JSON 当空对象，后面自然走 400 */
      try {
        if (b.all) {
          const list = (await fsp.readdir(IMG)).filter((f) => /\.(png|jpe?g|bmp|tiff?|mp4|webm|mov|m4v|ogv)$/i.test(f));
          const results = list.map((f) => ({ name: f, ...compressToWebp(f, { maxw: b.maxw || 2560, quality: b.quality || 84 }) }));
          return json(res, 200, { ok: true, results });
        }
        if (!b.name) return json(res, 400, { ok: false, error: '缺少文件名' });
        const r = compressToWebp(safeName(b.name), { maxw: b.maxw || 2560, quality: b.quality || 84 });
        return json(res, r.ok ? 200 : 400, r);
      } catch (e) {
        return json(res, 500, { ok: false, error: e.message });
      }
    }

    if (req.method === 'POST' && p === '/api/delete-image') {
      const b = (await readJson(req)) || {};   /* 坏 JSON 当空对象，后面自然走 400 */
      if (!b.name || typeof b.name !== 'string') return json(res, 400, { ok: false, error: '缺少文件名' });
      const src = path.join(IMG, path.basename(b.name));
      if (!fs.existsSync(src)) return json(res, 404, { ok: false, error: '图片不存在' });
      await fsp.mkdir(TRASH, { recursive: true });
      await fsp.rename(src, path.join(TRASH, Date.now() + '-' + path.basename(b.name)));
      return json(res, 200, { ok: true, note: '已移到 .trash/' });
    }

    /* 首页卡片 */
    if (req.method === 'GET' && p === '/api/cards') {
      const c = parseCards(await fsp.readFile(THEME_CFG, 'utf8'));
      if (!c) return json(res, 500, { ok: false, error: '主题配置里没有 cards: 段' });
      return json(res, 200, { ok: true, cards: c, images: (await listImages()).map((i) => '/img/' + i.name) });
    }
    if (req.method === 'POST' && p === '/api/cards') {
      const b = (await readJson(req)) || {};   /* 坏 JSON 当空对象，后面自然走 400 */
      const r = await exclusive(() => editTheme(() => writeCards({
        enable: b.enable !== false,
        title: b.title || '',
        subtitle: b.subtitle || '',
        items: (b.items || []).map((it) => ({
          name: it.name || '', desc: it.desc || '', url: it.url || '',
          img: it.img || '', tag: it.tag || '',
        })),
      })));
      return json(res, r.ok ? 200 : 400, r);
    }

    if (req.method === 'POST' && p === '/api/settings') {
      const b = (await readJson(req)) || {};   /* 坏 JSON 当空对象，后面自然走 400 */
      try {
        await exclusive(() => saveHome(b));
        return json(res, 200, { ok: true, changed: Object.keys(b) });
      } catch (error) {
        return json(res, 400, { ok: false, error: error.message });
      }
    }

    return json(res, 404, { ok: false, error: 'no route ' + p });
  } catch (e) {
    return json(res, 500, { ok: false, error: e.message });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('');
  console.log('  留白 · 网站管理程序');
  console.log('  ────────────────────────────────────────────');
  console.log('  面板：  http://127.0.0.1:' + PORT + '/');
  console.log('  项目：  ' + ROOT);
  console.log('');
  console.log('  部署策略：普通 push（不强推）、推前自动备份、');
  console.log('            推后回读验证、随时可一键回滚。');
  console.log('');
  console.log('  只监听本机。关掉这个窗口就停止。');
  console.log('');
  spawn('cmd', ['/c', 'start', '', 'http://127.0.0.1:' + PORT + '/'], { detached: true, stdio: 'ignore' }).unref();
});
