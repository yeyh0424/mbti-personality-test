# mbti-personality-test · MBTI 人格测试

> 单文件零依赖的 MBTI 人格测试页：90 题五维度（E/I · S/N · T/F · J/P + 第五维 A/T 坚定/易虑），中英双语一键切换，16 型 × A/T 详解、五维倾向条、历史漂移对比与 1080×1080 分享卡。
> A single-file, zero-dependency MBTI personality test: 90 questions across 5 dimensions (E/I · S/N · T/F · J/P plus a 5th A/T identity scale), bilingual zh/en UI, 16 types × A/T deep profiles, tendency bars, history drift comparison and a 1080×1080 share card.

[![Live Demo](https://img.shields.io/badge/Live%20Demo-mbti.zzurvanaes.info-7c5cff)](https://mbti.zzurvanaes.info)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
![Bilingual](https://img.shields.io/badge/UI-%E4%B8%AD%E8%8B%B1%E5%8F%8C%E8%AF%AD-00c3ff)
![Zero Dependency](https://img.shields.io/badge/JS-%E5%8D%95%E6%96%87%E4%BB%B6%E9%9B%B6%E4%BE%9D%E8%B5%96-f7df1e)

## 🌐 在线演示

**https://mbti.zzurvanaes.info** （公开访问，无需登入；作答与结果仅存浏览器 localStorage，**不上传任何数据**）

## ✨ 功能特性

- **90 题 × 5 维度**：E/I 外向–内向、S/N 实感–直觉、T/F 思考–情感、J/P 判断–感知，各 18 题；另加第五维 **A/T 坚定–易虑**（identity，口径同 16Personalities），结果形如 `INTJ-A`
- **防惯性作答设计**：每维度 10 正向 + 8 反向计分——一路「非常同意」只会得到 55.6% 而非满分；五维度轮转交错出题，避免连续同维暗示
- **5 级量表 → 百分比倾向**：每维 sum ∈ [-36, +36] 映射 0–100%，距 50 不足 5 点标注「倾向不明显」；未答题按中性计入分母，不凭空拔高
- **中英双语**：题目、界面、16 型详解全部双语，一键切换；`?lang=en&theme=light` URL 参数可直接指定
- **16 型 × A/T 详解**：每型特质概述 + 优势 3 + 盲点 3 + 职业方向 4 + 相处建议，A/T 两态分别解读
- **答题体验**：一屏一题 + 进度条 + 90 格题号导航（可回跳改答）+ 键盘 1–5 作答 / ←→ 翻题 / Esc 返回 + 作答自动前进
- **💾 本地暂存续答**：localStorage 自动保存，关掉再开从上次进度继续
- **📈 历史漂移对比**：结果历史（上限 20 条，含答案快照）逐维对比上次倾向变化，「查看上次结果」可完整还原
- **📸 分享卡**：Canvas 生成 1080×1080 结果卡（类型徽章 + 五维倾向条 + 双语结语）一键下载；复制文字结论带 fallback
- **🎨 科技风深浅色主题**：CSS 变量驱动，localStorage 记忆，跟随系统偏好
- **♿ 细节**：`prefers-reduced-motion` 降级、focus-visible、读屏友好标签

## 🛠 技术栈

- **纯前端单文件**：原生 HTML + CSS + JavaScript + Canvas 2D，**无任何第三方依赖 / 无外部资源请求**
- **计分引擎为纯函数**：`scoreAnswers(answers)` 与 UI 完全解耦，`module.exports` 暴露供 Node 直测；浏览器内 `?selftest=1` 可跑引擎 16 项自检
- **持久化**：浏览器 localStorage（键 `mbti90_v1`），无后端 / 无数据库 / 无网络请求
- **部署**（在线站）：Node 原生零依赖静态服务（仅绑 127.0.0.1）+ Cloudflare 命名隧道；ETag/Last-Modified 304 + gzip + CSP + HSTS + http→308

## 🚀 本地运行

直接用浏览器打开 `index.html` 即可测试（单文件，无需构建 / 无需服务器）。

如需本地静态服务，任意静态服务器均可，例如：

```bash
npx serve .
# 或 python -m http.server 8080
```

## 🧪 测试

`tests/headless-test.cjs` 共 **55 项**断言通过（Node `vm` + DOM 桩无头测试，零依赖）：

```bash
node tests/headless-test.cjs
```

覆盖：引擎 16 项（方向计分 / 反向题防惯性 / 临界带 / 未答中性 / 16 型全覆盖）+ 首页 / 语言 / 主题切换 + 答题交互与自动前进 + 题号导航回跳 + 结果页与分享 + 历史漂移与答案还原 + 持久化续答 + URL 参数 + 损坏存档回退 + `?selftest=1` 自测模式。

## 🔒 安全与隐私说明

- 纯客户端测试，**无后端 / 无网络请求 / 无密钥**；作答、结果与历史仅存浏览器 localStorage，绝不上传
- 结果仅供自我探索参考，非临床诊断工具
- 仓库不含任何部署路径 / 访问码 / 个人数据；在线站与仓库副本为同一份纯净单文件（在线站另挂站长自建的反馈入口，不属于本仓库）

## 📄 License

[MIT](LICENSE) © 2026 叶宥宏 (yeyh0424)