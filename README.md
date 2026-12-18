# mbti-personality-test · MBTI 人格测试

> 单文件零依赖的 MBTI 人格测试页（标准化题库 v2）：90 题五维度（E/I · S/N · T/F · J/P + 第五维 A/T 坚定/易虑），每维 6 facet × 3 题、9 正 9 反平衡计分，标准指导语 + 作答一致性检查，中英双语一键切换，16 型 × A/T 详解、五维倾向条、历史漂移对比与 1080×1080 分享卡。
> A single-file, zero-dependency MBTI personality test (standardized item bank v2): 90 questions across 5 dimensions (E/I · S/N · T/F · J/P plus a 5th A/T identity scale), 6 facets × 3 items per dimension with balanced 9+/9− keying, standard instructions and a response-consistency check, bilingual zh/en UI, 16 types × A/T deep profiles, tendency bars, history drift comparison and a 1080×1080 share card.

[![Live Demo](https://img.shields.io/badge/Live%20Demo-mbti.zzurvanaes.info-7c5cff)](https://mbti.zzurvanaes.info)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
![Bilingual](https://img.shields.io/badge/UI-%E4%B8%AD%E8%8B%B1%E5%8F%8C%E8%AF%AD-00c3ff)
![Zero Dependency](https://img.shields.io/badge/JS-%E5%8D%95%E6%96%87%E4%BB%B6%E9%9B%B6%E4%BE%9D%E8%B5%96-f7df1e)

## 🌐 在线演示

**https://mbti.zzurvanaes.info** （公开访问，无需登入；作答与结果仅存浏览器 localStorage，**不上传任何数据**）

## ✨ 功能特性

- **90 题 × 5 维度**：E/I 外向–内向、S/N 实感–直觉、T/F 思考–情感、J/P 判断–感知，各 18 题；另加第五维 **A/T 坚定–易虑**（identity，口径同 16Personalities），结果形如 `INTJ-A`
- **标准化题库 v2**：每维度 **6 个 facet（子面）× 3 题** 全覆盖（如 EI：群居/表达/主动/能量/焦点/广度），题面行为化、单义化，剔除跨维度污染与社会赞许性表述
- **平衡计分（balanced keying）**：每维度 **9 正向 + 9 反向**——一路选同一档位会被完全中和为各维恰好 50%，彻底消除默认同意偏差；五维度轮转交错出题，避免连续同维暗示
- **标准指导语**：首页五条作答须知（按平时的我/无对错/第一直觉/少选中立/以近半年常态为准）
- **作答效度检查**：**一致性指数**（30 组同主题正反配对题，0–100% 三级评价）+ **惯性作答警示**（同一档位占比 ≥80% 时提示区分度不足），结果页「作答质量」面板展示，分享文案附一致性
- **平局惯例**：恰好 50% 的维度按官方 MBTI 惯例取 **I / N / F / P**（AT 无官方惯例，默认 A）
- **5 级量表 → 百分比倾向**：每维 sum ∈ [-36, +36] 映射 0–100%，距 50 不足 5 点标注「倾向不明显」；未答题按中性计入分母，不凭空拔高
- **中英双语**：题目、界面、16 型详解全部双语，一键切换；`?lang=en&theme=light` URL 参数可直接指定
- **16 型 × A/T 详解**：每型特质概述 + 优势 3 + 盲点 3 + 职业方向 4 + 相处建议，A/T 两态分别解读
- **答题体验**：一屏一题 + 进度条 + 90 格题号导航（可回跳改答）+ 键盘 1–5 作答 / ←→ 翻题 / Esc 返回 + 作答自动前进
- **💾 本地暂存续答**：localStorage 自动保存（键 `mbti90_v2`），关掉再开从上次进度继续；旧版 v1 数据保留不删、不参与新版对比
- **📈 历史漂移对比**：结果历史（上限 20 条，含答案快照）逐维对比上次倾向变化，「查看上次结果」可完整还原
- **📸 分享卡**：Canvas 生成 1080×1080 结果卡（类型徽章 + 五维倾向条 + 双语结语）一键下载；复制文字结论带 fallback
- **🎨 科技风深浅色主题**：CSS 变量驱动，localStorage 记忆，跟随系统偏好
- **♿ 细节**：`prefers-reduced-motion` 降级、focus-visible、读屏友好标签

## 🛠 技术栈

- **纯前端单文件**：原生 HTML + CSS + JavaScript + Canvas 2D，**无任何第三方依赖 / 无外部资源请求**
- **计分引擎为纯函数**：`scoreAnswers(answers)` 与 `validity(answers)` 和 UI 完全解耦，`module.exports` 暴露供 Node 直测；浏览器内 `?selftest=1` 可跑引擎 22 项自检
- **持久化**：浏览器 localStorage（键 `mbti90_v2`），无后端 / 无数据库 / 无网络请求
- **部署**（在线站）：Node 原生零依赖静态服务（仅绑 127.0.0.1）+ Cloudflare 命名隧道；ETag/Last-Modified 304 + gzip + CSP + HSTS + http→308

## 🚀 本地运行

直接用浏览器打开 `index.html` 即可测试（单文件，无需构建 / 无需服务器）。

如需本地静态服务，任意静态服务器均可，例如：

```bash
npx serve .
# 或 python -m http.server 8080
```

## 🧪 测试

`tests/headless-test.cjs` 共 **70 项**断言通过（Node `vm` + DOM 桩无头测试，零依赖）：

```bash
node tests/headless-test.cjs
```

覆盖：引擎 22 项（9 正 9 反平衡计分 / 6 facet × 3 覆盖 / 惯性全 5 中和为 50% / 平局 I/N/F/P/A 惯例 / 一致性配对 30 对 / 矛盾作答 0% low / 惯性警示 / 空作答不误报）+ 首页标准指导语 + 语言 / 主题切换 + 答题交互与自动前进 + 题号导航回跳 + 结果页与作答质量面板 + 分享（含一致性）+ 历史漂移与答案还原 + 持久化续答 + URL 参数 + 损坏存档回退 + v1 旧档保留提示 + `?selftest=1` 自测模式。

## 🔒 安全与隐私说明

- 纯客户端测试，**无后端 / 无网络请求 / 无密钥**；作答、结果与历史仅存浏览器 localStorage，绝不上传
- 结果仅供自我探索参考，非临床诊断工具
- 仓库不含任何部署路径 / 访问码 / 个人数据；在线站与仓库副本为同一份纯净单文件（在线站另挂站长自建的反馈入口，不属于本仓库）

## 📄 License

[MIT](LICENSE) © 2026 叶宥宏 (yeyh0424)