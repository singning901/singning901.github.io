# 这个项目的规矩（改之前先读）

## ★ 动画改动必须先预览

**任何涉及动画、动效、过渡、缓动、滚动效果的改动，改完必须先起预览让本人看过，
得到确认后才允许发布。不许改完直接发布。**

预览方式（二选一）：

- 面板：`网站管理.cmd` → 构建发布 → 启动预览 → 打开 http://localhost:4000
- 命令行：先起 `node admin/server.mjs`，再 `POST /api/preview`，然后开 http://localhost:4000

**验证预览真的起来了**再告诉本人去看，别只说"起好了"。

---

## 预览会锁住 themes/，改文件前必须先关

`hexo server`（预览）会锁住 `themes/` 目录。此时写 `themes/` 下的任何文件都会报：

```
ReplaceFileW EIO (Win32 32)
```

**改主题文件之前，先把 hexo server 停掉**：

```powershell
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'hexo' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
```

停完确认文件可写（能 Open 独占），再动手。

---

## 发布流程

**只用面板的保守发布，绝不用 `hexo deploy`。**

`hexo deploy` 在项目根跑 git，会把 `src` 分支的内容**强推覆盖 `main`** —— 历史上出过一次事故。

正确的发布：面板 → 构建发布 → 构建发布。它会走：
预检 → 快照 `.backups/` → 给 `origin/main` 打备份标签 → 镜像 `public/` → **普通 push（不强推）**
→ 回读线上验证。

**后台跑发布任务用工具自带的 `run_in_background`，不要用 PowerShell 的 `Start-Job`** ——
后者在命令返回时会被杀掉，发布中途断掉（出过一次，提交停在本地没推上去）。

---

## 两个 git 仓库别搞混

| 位置 | 分支 | 内容 |
|---|---|---|
| 项目根 `singning901-blog/` | **`src`** | 源码：主题、面板、文章、配置 |
| `项目根/.deploy/` | **`main`** | 构建产物 → 线上网站 |

推源码：`git push origin src`（安全，不碰线上）
推网站：只能在 `.deploy/` 里推 `main`

---

## 资源要带缓存戳

CSS/JS 一律用 `<%- vurl('/css/liubai.css') %>`，不要用 `url_for`。

GitHub Pages 给静态资源发约 10 分钟长缓存。文件名不变时浏览器会继续吃旧文件，
表现为「线上明明更新了，刷新还是老样子，必须 Ctrl+Shift+R」。

`themes/liubai/scripts/cachebust.js` 会按文件内容算 md5 前 8 位当 `?v=` 戳。

---

## 主题设计上的既有约定

- **头图上不要加第二条 `animation`** —— `.hero-media` 已有 `kenburns`，
  同一元素两条 animation 会互相顶掉，表现为「头图抽一下」。视差挂在 `.hero-img` 上。
- **给元素加颜色覆盖规则时，先检查它自己有没有写死 `color`** ——
  写死的会挡住继承（`.wm-sq` 就踩过这个坑，导致 `data-tone` 失效、深色头图上字看不见）。
- **换组件时把旧约束一起扫掉** —— 换掉手绘词标后，`.brand-mark { width: 116px }`
  和 `overflow: hidden` 这些为旧组件设的约束还留着，导致新标识显示不全。
- **首屏文字明暗是手动配置**（`hero.tone_day` / `hero.tone_night`），
  不做自动识别 —— 试过 canvas 采样，中间调图片上会摇摆。
- 交互时长控制在 **180–300ms**（来自 ui-ux-pro-max 的 Duration Timing 规则）。
  环境动效不受此限。

---

## 内容不要碰「第二课堂积分表」

`C:\Users\singning\OneDrive\桌面\202418040238陈鹏宇.xlsx` 以及 `桌面\支撑材料\`。

**只加不改。** 本人明确说过：不要修改他保存过的单元格，只负责追加新行。
文件被 Excel 打开时写入会 `PermissionError`，先确认没锁。
