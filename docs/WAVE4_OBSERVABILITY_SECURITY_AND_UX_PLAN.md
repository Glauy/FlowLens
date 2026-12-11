# FlowLens Wave 4：可观测性核算、安全加固与产品闭环实施计划

> **文档定位**：本计划承接已完成并验证的 Wave 1 ~ Wave 3（`docs/ENGINEERING_HARDENING_AND_P1_PLAN.md`），基于全仓 ~5.1 万行代码深度复审结果，聚焦 **P0（硬伤根治与可观测核算）** 与 **P1（ComfyUI 产品闭环与架构减债）**，并保留 P2（本地 ComfyUI `/object_info` 生态连接器）作为后续波次规划。

---

## 一、P0：成本、可观测性与安全可靠性加固

| 编号 | 痛点与根因 | 实施方案 | 验收标准 |
| :--- | :--- | :--- | :--- |
| **W4-P0-1** | **多模态 ReAct 循环重复传图（3× 视觉 Token 浪费）**：`piEmbeddedAdapter` 在 `for (step = 1..4)` 每一步都将原图重新编码发送给 LLM | 仅在 `step === 1` 携带图片附件；后续步骤通过 `observations` 与视觉摘要继续推理，避免重复上传二进制图片 | 含图片的多步 ReAct 仅 Step 1 传图，Trace `llm` Span 属性明确标注 `imagesSent` 数量 |
| **W4-P0-2** | **全链路缺少 Token 用量核算**：`LlmJsonResult` 未透传各模型返回的 `usage`，Trace 工作台仅有耗时、Eval 无法校验 Token 预算 | 在 `LlmJsonResult`、`AgentTraceSpan`、`AgentTraceRecord` 新增标准 `usage`（`promptTokens / completionTokens / totalTokens`）；打通 Gemini (`usageMetadata`) 与 OpenAI 兼容/OpenCode (`usage`)；在 Trace 视图展示汇总并在 Eval 新增 `max_tokens` 断言 | 真实 LLM 轨迹与 Span 面板清晰展示输入/输出/总 Token 数；Eval 支持 `max_tokens` 预算回归 |
| **W4-P0-3** | **主推理入口缺少并发护栏 & Trace 重放内存偏大**：`/api/v1/assistant/tasks` 与 `/api/llm/organize-workflow` 无并发上限；`replayPayloads` 缓存完整 Base64 大图易引发内存膨胀 | 新增轻量级服务端并发门控中间件（任务流最大并发 6、组织接口最大并发 4，超限返回 429 JSON）；`AgentTraceStore` 注册重放快照时自动裁剪超大 Base64 图片并限制单条快照上限 | 超限请求返回标准 429 JSON；长时间开发调试不发生内存失控 |
| **W4-P0-4** | **SQLite 素材直出缺少安全响应头 & 外链安全校验分散**：`/api/v1/storage/assets/:id/content` 按原 MIME 直出（含 `.svg`）；内网拦截逻辑在多文件重复且漏掉 IPv6 映射地址 | 素材直出统一补齐 `X-Content-Type-Options: nosniff`、`Content-Security-Policy: default-src 'none'; sandbox`，对 SVG/HTML/XML 等可执行类型附加 `Content-Disposition: attachment`；抽离 `server/config/urlSafety.ts` 统一覆盖 IPv4/IPv6 内网与回环拦截 | 浏览器打开任意素材直链均受沙箱与防嗅探保护；IPv4/IPv6 私有与回环地址统一拦截 |

---

## 二、P1：ComfyUI 垂直产品闭环、评测基线与架构减债

| 编号 | 痛点与根因 | 实施方案 | 验收标准 |
| :--- | :--- | :--- | :--- |
| **W4-P1-1** | **Eval 回归评测无历史基线对比**：`lastRunSummary` 仅存内存，重启丢失，修改 Prompt/Skill 后难以对比涨跌 | 将最近 20 次评测摘要持久化到 `.flowlens/agent_eval_history.json`（或 `.flowlens-dev/`）；`GET /evals` 返回 `history` 与 `previousRun`；前端 `TraceEvalPanel` 展示通过率、总耗时与总 Token 的基线 Diff 徽章 | 重启后历史评测仍可查；每次回归自动高亮与上次基线的指标变化 |
| **W4-P1-2** | **素材池 `.txt` / `.md` 提示词资产未接入 Agent 工具链**：创作者保存的提示词/参数文本素材无法被副驾读取 | 新增原子工具 `read_workflow_text_assets`，前端在发送请求时轻量附带当前工作流关联文本素材摘要（自动做长度裁剪与安全解码），打通“读取文本素材 → 提示词优化 → 声明式改参提案”闭环 | Agent 可按需读取工作流关联的 `.txt`/`.md` 素材内容并参与推理 |
| **W4-P1-3** | **导入后缺少「近似工作流提醒」与「一键 AI 自动建档」**：`ImportModal` 已有 PNG/WebP 反解析，但仅做精确指纹去重，缺少建档闭环 | 新增基于节点类型集合 Jaccard 相似度的轻量拓扑近似检测（>= 0.72 自动提示已有高相似工作流）；导入成功后提供「打开画布并 AI 自动建档」快捷动作，自动唤起副驾完成简介/标签/装机清单生成 | 微调节点版本导入时准确给出相似流提示；单次点击直达 AI 建档 |
| **W4-P1-4** | **核心单体文件拆层 + 真流式体验增强**：`useProductAgent.ts`（1,304 行）与 `comfyDomainExecutor.ts`（1,398 行）职责过重；长文本回答一次性弹出 | 将 `useProductAgent.ts` 的会话持久化拆出 `src/hooks/agent/agentSessionStore.ts`、提案与撤销执行拆出 `src/hooks/agent/proposalExecutor.ts`；将 `comfyDomainExecutor.ts` 的实体匹配与路由辅助拆出 `server/agent/packs/flowlens/tools/comfyIntentHelpers.ts`；长篇最终回答采用分段增量 SSE 推送改善首屏阅读节奏 | 核心模块职责单一清晰、无循环依赖、对外契约 100% 兼容 |
| **W4-P1-5** | **建立零依赖自动化回归测试基线（`npm test`）**：工程缺少一键自动化测试门禁 | 使用 Node 原生 `node:test` + `tsx` 编写 `tests/core.test.ts`，覆盖 URL 安全校验（IPv4/IPv6）、工作流解析与相似度计算、图片附件清洗、提案校验、Python 代理开关及 Eval 断言引擎，并在 `package.json` 注册 `"test"` 脚本 | `npm test` 秒级全绿通过，成为每次修改的固定质量门禁 |

---

## 三、P2（留作后续波次规划）

- **真实本地 ComfyUI 服务联动（`COMFYUI_API_URL`）**：对接 `/object_info` 与模型目录，实现 100% 精准的本机缺失节点与权重核验。
- **LLM 最终结论原生 Token-by-Token 流式协议**：在底层 `LlmClientAdapter` 新增 `streamText` 方法，与结构化决策步解耦。
- **`GraphCanvas.tsx`（2,170 行）进一步按推演控制栏/子图导航/快捷键层拆解**。

---

## 四、实施状态追踪

- [x] 全栈代码复审与 Wave 4 计划文档沉淀
- [x] P0-1 & P0-2：多模态重复传图修复 + 全链路 Token 统计与 Trace/Eval 接入
- [x] P0-3 & P0-4：并发护栏、重放内存裁剪、素材安全响应头与统一 IPv4/IPv6 出站安全校验
- [x] P1-1：Eval 历史基线持久化与 Diff 对比面板
- [x] P1-2 & P1-3：`read_workflow_text_assets` 工具 + 导入相似度提示与一键 AI 自动建档
- [x] P1-4 & P1-5：核心单体拆层 + `npm test` 零依赖自动化回归测试基线
