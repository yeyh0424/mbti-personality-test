# mbti-personality-test · MBTI 人格测试

> 多题库 MBTI 人格测试（标准化题库 v2）：**28 快测 / 48 经典 / 60 标准 / 90 完整** 四档任选，小题库由 90 题母库确定性派生（保留 facet 覆盖与正反配对）；平衡计分 + 标准指导语 + 作答一致性检查，中英双语一键切换，16 型详解、倾向条、历史漂移与 1080×1080 分享卡。**可选**注册登入 + 个人中心（云端记录同步）+ 本地大模型 AI 深度解读——游客模式开箱即用，不登入不上传任何数据。
> A multi-bank MBTI personality test (standardized item bank v2): choose **28-item Quick / 48-item Classic / 60-item Standard / 90-item Full** — smaller banks are deterministically derived from the 90-item master bank, keeping facet coverage and opposite-keyed pairs. Balanced keying, standard instructions, response-consistency check, bilingual zh/en UI, 16 type profiles, tendency bars, history drift and a 1080×1080 share card. **Optional** sign-up/sign-in + personal center (cloud sync) + local-LLM AI insights — guest mode works out of the box and uploads nothing.

[![Live Demo](https://img.shields.io/badge/Live%20Demo-mbti.zzurvanaes.info-7c5cff)](https://mbti.zzurvanaes.info)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
![Bilingual](https://img.shields.io/badge/UI-%E4%B8%AD%E8%8B%B1%E5%8F%8C%E8%AF%AD-00c3ff)
![Zero npm Dependency](https://img.shields.io/badge/npm-%E9%9B%B6%E4%BE%9D%E8%B5%96-f7df1e)

## 🌐 在线演示

**https://mbti.zzurvanaes.info** （公开访问；游客作答仅存浏览器 localStorage，登入后可选云同步与 AI 解读，数据仅存本站服务器）

## ✨ 功能特性

### 多题库（第十七轮）

- **四档题库**：⚡ 28 快测（经典四维度速览 ≈3 分钟）/ 🎯 48 经典（四维度 6+6 平衡计分 ≈6 分钟）/ 📋 60 标准（五维度 6+6 ≈8 分钟）/ 🔬 90 完整（五维度 9+9 ≈15 分钟）
- **确定性派生**：小题库从 90 题母库按 facet 规则抽取（每 facet 首正+首反配对），保留子面覆盖与平衡计分；48/60 每维恰 6 正 6 反、90 每维 9 正 9 反——惯性全选同档完全中和为 50%（28 题为 4+3 结构，偏差上限 ±7.1）
- **28/48 出经典四字母型**（如 `INFP`，无 A/T 后缀）；**60/90 含第五维 A/T**（口径同 16Personalities），出 `INFP-A` 型
- 一致性配对数随题库缩放：28→12 组 / 48→24 / 60→30 / 90→30；历史漂移仅在**同题库同版本**内比较；`?bank=std60` URL 参数直达

### 标准化题库 v2

- 每维度 **6 facet × 3 题** 全覆盖，题面行为化、单义化，剔除跨维度污染与社会赞许性表述
- **标准指导语**五条（按平时的我/无对错/第一直觉/少选中立/近半年常态）
- **作答效度**：一致性指数（同主题正反配对，0–100% 三级评价）+ 惯性作答警示（同档占比 ≥80%）
- **平局惯例**：恰 50% 按官方 MBTI 取 **I/N/F/P**（AT 默认 A）；距 50 不足 5 点标「倾向不明显」

### 帐号与个人中心（可选，需运行 server.cjs）

- **注册/登入**：scrypt（N=16384 r=8 p=1）密码哈希 + DB 会话 cookie（HttpOnly / SameSite=Lax / https 加 Secure，7 天）；8 次失败锁 IP 15 分钟、注册每 IP 每小时 5 个、失败延迟 400ms
- **个人中心**：累计测验/平均一致性/最近类型统计 + 按题库分布；云端记录（上限 200 条，客户端生成 id → 跨设备幂等 upsert）查看/软删除/导出 JSON；改密即时吊销其他设备会话；注销帐号级联清除全部数据
- **游客记录合并**：登入时云端为空且本地有记录 → 自动合并上云
- **登出**清空本机镜像（数据仍在服务器）；游客/file:// 模式永不触网

### 🤖 AI 深度解读（可选，需本地 Ollama）

- 基于类型 + 各维百分比 + 作答一致性 + 近 3 次同题库漂移，由本地大模型（默认 `qwen3:8b`）生成四段式解读（类型画像/维度细节/作答质量与漂移/成长建议）
- **NDJSON 流式打字机**：job 轮询即时回 partial 文本（长生成不被 CDN 超时切断）；done 才落库并随记录云同步
- **持久缓存**（参数指纹 sha256，重启仍在，保留 500 条）+ 每用户 15s 冷却 + 全站每日 300 次上限 + 忙碌锁；「重新生成」带 force 跳过缓存
- Ollama 不在线 → 面板自动隐藏/503 降级，测试与游客功能完全不受影响

### 通用

- **中英双语**：题目、界面、16 型详解全双语；`?lang=en&theme=light` URL 参数
- **答题体验**：一屏一题 + 进度条 + 题号导航回跳 + 键盘 1–5 / ←→ / Esc + 自动前进
- **💾 本地暂存续答**（键 `mbti90_v2`，旧 v1 保留不删）；**📈 历史漂移**（上限 20 条含答案快照）；**📸 1080×1080 Canvas 分享卡** + 复制结论（含一致性）
- **🎨 科技风深浅色主题**、`prefers-reduced-motion` 降级、focus-visible

## 🛠 技术栈

- **客户端单文件**：`index.html` 原生 HTML/CSS/JS/Canvas，零第三方依赖；计分引擎纯函数（`scoreAnswers(answers, bankId)` / `validity(answers, bankId)` / `bankItems(bankId)`），`module.exports` 供 Node 直测，浏览器 `?selftest=1` 跑引擎 **36** 项自检
- **服务端（可选）**：`server.cjs` + `lib/db.cjs` + `lib/auth.cjs`，Node ≥ 24（内置 `node:sqlite`，**零 npm 依赖**）；WAL + `PRAGMA user_version` 迁移（v1 帐号会话 / v2 云端记录 / v3 AI 缓存与每日计数）
- **优雅降级**：客户端 probe `/api/health` 失败（file:// / 纯静态托管）→ 游客模式全功能，帐号/AI 入口不出现
- **安全**：CSP（connect-src 'self'）、ETag/Last-Modified 304 + gzip + HSTS + http→308、请求体 64KB 上限、纪录全字段服务端校验（题库/类型/百分比/答案值域）、跨用户隔离与 id 冲突防护

## 🚀 本地运行

**游客模式**：浏览器直接打开 `index.html`（无需构建/服务器）。

**完整模式**（帐号 + 云同步 + AI）：

```bash
node server.cjs            # http://127.0.0.1:8808，数据存 runtime/mbti.db
# 可选环境变量：MBTI_PORT / MBTI_DATA_DIR / MBTI_SOURCE / MBTI_OLLAMA_URL / MBTI_OLLAMA_MODEL
# AI 需要本地 Ollama（https://ollama.com）并拉取模型：ollama pull qwen3:8b
```

## 🧪 测试

```bash
node tests/headless-test.cjs   # 123 项：引擎 36 + UI/多题库/持久化 + fetch 桩模拟注册登入/个人中心/AI 全流
node tests/api-test.cjs        # 59 项：真实 HTTP 集成（临时 8818 独立实例 + 临时数据目录，自清理）
```

- headless：引擎 36（平衡计分/facet/派生题库/平局/效度）+ 多题库选题 UI + 游客降级 + 注册登入/合并上云/改密/导出/注销 + AI 打字机/缓存/冷却/force（fetch 桩，零网络）
- api：health/CSP/405 → 注册登入会话/锁定节流 → 纪录 upsert/配额/隔离/软删 → 改密吊销/注销级联 → 请求体防护 → AI 管线（Ollama 在线时真跑生成+缓存命中；离线验证 503 降级）

## 🔒 安全与隐私说明

- **游客模式零上传**：不登入时作答、结果与历史仅存浏览器 localStorage，永不触网
- 登入后数据仅存运行者自己的服务器（SQLite）；密码 scrypt 哈希，会话 DB 存储可即时吊销；注销帐号级联删除全部记录
- AI 由运行者本地 Ollama 生成，不经任何第三方云 API
- 结果仅供自我探索参考，**非临床诊断工具**
- 仓库不含任何部署路径 / 访问码 / 个人数据；在线站另挂站长自建的反馈入口，不属于本仓库

## 📄 License

[MIT](LICENSE) © 2026 叶宥宏 (yeyh0424)