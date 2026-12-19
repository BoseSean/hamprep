# HamPrep 离线刷题

Offline-first study app (PWA) for the US amateur radio license exams: Technician, General and Extra.

美国业余无线电执照考试刷题 PWA。打开一次就把三个级别的题库和电路图全部缓存到本机，之后断网（飞行模式）也能用。

- **在线使用 / 安装：** https://bosesean.github.io/hamprep/
- **单文件离线版：** [hamprep-offline.html](https://bosesean.github.io/hamprep/hamprep-offline.html)。下载后用浏览器直接打开，适合电脑。

## 安装到手机

1. 用手机浏览器打开上面的网址，等首页右上角显示「离线就绪」。
2. Android Chrome：菜单 → 安装应用。iPhone Safari：分享 → 添加到主屏幕。
3. 开飞行模式，从图标打开试一次。

进度保存在浏览器里（localStorage）。换设备或换浏览器时，用「设置 → 导出 / 导入进度」搬记录。

## 功能

- **讲解：** 每道题都有一段中文讲解（关键术语附英文），答完题、翻开闪卡、看考试错题和浏览题库时都能看到。
- **智能学习：** 答错的题隔 3–5 题再出现，答对的题间隔逐步拉长。间隔按作答次数计，不按时间。
- **其他练习：** 闪卡、错题复习、收藏，以及题库搜索和筛选。
- **模拟考试：** 按真实规则每组随机 1 题（35 / 35 / 50 题，及格 26 / 26 / 37），可以中途离开再继续。
- **统计：** 通过率预测、预计得分、已见 / 已掌握、分项和分组掌握度、进步曲线、每日答题、考试记录。
- **其他：** 打乱选项（“All these choices are correct”这类选项保持原位）、深色模式、键盘快捷键（A–D / 1–4 作答，Enter 下一题，S 收藏）。

## 题库

| 级别 | 题库 | 题数 | 版本 |
|---|---|---|---|
| Technician (Element 2) | 2026–2030 | 409 | 2026-02-19 修订版 |
| General (Element 3) | 2023–2027 | 423 | 第 6 次勘误，2026-02-04 |
| Extra (Element 4) | 2024–2028 | 599 | 第 4 次勘误，2026-02-04 |

官方勘误撤下的题已经去掉，每道题的题干和选项都和 NCVEC 官方 PDF 核对过。

讲解是本项目原创的中文说明，由 AI 按 `tools/explain_brief.md` 的规范撰写，再由另一轮 AI 独立复核，计算题都验算过。仍可能有错漏，以官方答案为准；发现问题欢迎提 issue。

## 通过率预测怎么算

每道题的答对概率从 25%（瞎猜）起步，只看最近 8 次作答：答对一次，补上与 100% 差距的 60%；答错一次，乘以 0.3。真实考试每组只抽 1 题，所以每组的概率取组内平均。通过率就是各组独立伯努利变量之和不低于及格线的概率（Poisson-binomial）。没见过的题按瞎猜算，所以要覆盖大半题库，这个数才会明显上涨。

## 开发

```
src/        index.html, app.js, sw.js 模板, icon.svg
assets/     题库 JSON、讲解（explain/）、图、字体、图标
docs/       构建产物，GitHub Pages 从这里发布
tools/      从上游重新生成题库数据；讲解的撰写规范和校验工具
tests/      端到端测试
```

- `python3 build.py` 从 `src/` 和 `assets/` 生成 `docs/` 和 `dist/hamprep-pwa.zip`。只用到标准库。
- 改了 `src/` 或 `assets/` 之后，要重新 build 并提交 `docs/`。Service Worker 的缓存名是站点文件的哈希，已安装的设备只有在 `docs/` 变化时才会更新。
- 讲解在 `assets/explain/<级别>.json`（题号 → 文本），build 时并进每道题的 `x` 字段。改完跑 `python3 tools/explain.py audit` 检查：每题都有、纯文本、没有用字母指代选项（app 会打乱选项顺序）。
- 更新题库：`python3 tools/make_data.py <ham_radio_question_pool 的本地克隆>`。需要 `pdftotext` 和 Pillow。NCVEC 发布新题库时，先改脚本里的 `POOLS`。
- 测试：`python3 tests/test_e2e.py`。需要 Playwright 和 Chromium；想用系统 Chrome 就设置 `CHROME_PATH`。

## 来源与许可

- 题目、选项和图：NCVEC Question Pool Committee 发布的公有领域题库。
- 题库 JSON 和图片整理自 [russolsen/ham_radio_question_pool](https://github.com/russolsen/ham_radio_question_pool)，许可为 Apache-2.0，见 `assets/LICENSE-question-data.txt`。
- 字体 Inter Tight：SIL Open Font License 1.1，见 `assets/fonts/OFL.txt`。
- 讲解：本项目原创。本项目与 HamStudy.org 无关，也不包含其讲解内容。
