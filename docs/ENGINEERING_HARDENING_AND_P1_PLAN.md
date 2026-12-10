# FlowLens 全方位工程加固与 P1 演进实施计划

> **文档定位**：本计划基于对 FlowLens 全栈代码（LLM Provider 网关、Agent 运行时与路由、SQLite/IndexedDB 存储层、前端 Hook 与交互组件）的系统审查，按「先修底座缺陷 → 再提 ComfyUI 垂直体验 → 最终对齐 Python 迁移与 Eval」分三波推进。

---

## 一、现状审查摘要

FlowLens 已完成的核心资产：
- 标准 `NODE_ENV`（`development` / `production`）环境区分与开发期独立 **Agent Trace 可观测工作台**（DAG 图 / 瀑布 / 叙事三视图 + SSE 实时流 + 一键 Replay）。
- **Prompt / Skill / Atomic Tool Registry** 治理中心与可视化编辑器（`AgentRegistryModal`）。
- **Phase P0 全产品嵌入式 Agent**：多轮 `conversationHistory`、`workflowNote` 注入、8 个原子工具、6 个 ComfyUI 领域 Skill、声明式 `paramPatches` 改参提案与 4 个原生业务入口。

本次审查识别出的 5 类结构性问题与推进波次如下。

---

## 二、Wave 1：底座加固（稳定性 · 性能 · 安全边界 · 状态隔离）

### 1.1 LLM 网关与 Agent 运行时可靠性
| 编号 | 问题 | 改造方案 | 验收标准 |
| :--- | :--- | :--- | :--- |
| W1-1 | `LlmJsonRequest` 未透传 `AbortSignal`，用户点「停止」后端仍继续烧 Token | 扩展 `LlmJsonRequest` 支持 `signal?: AbortSignal` 与 `timeoutMs?: number`；`piEmbeddedAdapter` 透传 `signal` 到所有 Provider | 中止客户端请求后，服务端 `fetch`/SDK 立即中止，Trace Span 正确落盘为中止状态 |
| W1-2 | 非 Gemini Provider 缺少重试；`GeminiProviderAdapter` 无超时；思考模型输出 `<think>` 块导致 JSON 解析失败 | 统一加入指数退避重试（`429`/`502`/`503` 与单次 `INVALID_JSON_OUTPUT`）；`GeminiProviderAdapter` 补齐超时控制；`extractJsonFromLlmText` 自动剥离 `<think>...</think>` 与尾随逗号修复；思考模型自动跳过不兼容的 `response_format: json_object` | 连续执行与 Replay 不再因偶发格式抖动直接失败 |
| W1-3 | 生产环境 `PUT /prompts/:id`、`PUT /skills/:id` 无写保护；Replay 无并发上限；`server.ts` 无 API JSON 错误中间件 | 生产环境默认锁定 Registry 写接口（仅开发态或显式配置允许）；Replay 限制最大并发 2 路并附带 120s 超时；新增 `/api/*` 统一 JSON 错误处理（413 超大包 / 400 非法 JSON / 500 兜底） | 生产态写 Registry 返回 403 JSON；超大包/非法 JSON 均返回标准 JSON |

### 1.2 SQLite 存储层与 Workspace API 健壮性
| 编号 | 问题 | 改造方案 | 验收标准 |
| :--- | :--- | :--- | :--- |
| W1-4 | `workspaceRouter.ts` 路由缺少 `try/catch` 与入参校验 | 封装 `asyncHandler` 与字段校验，避免未捕获异常挂起请求或泄露原生 SQLite 错误 | 非法入参返回 400 结构化 JSON，不产生未处理 Promise 拒绝 |
| W1-5 | `sqliteWorkspaceRepository.ts` 文件名清洗允许 `.`，且缺少 `path.resolve` 严格目录边界校验 | 禁用危险相对路径片段，所有磁盘读写统一通过 `resolveSafePath(baseDir, relPath)` 校验严格位于 `workspaceDir` 内 | 任何含 `..` 或越界路径的读写请求均被安全拦截 |
| W1-6 | `getWorkflowAssets` 存在 N+1 查询；`exportFullBackup` 在 SQLite 模式下导出相对 URL 导致跨机恢复丢图；`importFullBackup` 无事务 | `getWorkflowAssets` 改写为单条 `SQL JOIN`；导出备份时将磁盘图片转回 `data:` URL 内嵌；导入备份包裹 SQLite 事务 | 备份包可跨 IndexedDB / SQLite 完整迁移；中途报错整包回滚 |

### 1.3 工作流导入体验修复 + ComfyUI PNG/WebP 成果图反向解析
| 编号 | 问题 | 改造方案 | 验收标准 |
| :--- | :--- | :--- | :--- |
| W1-7 | `ImportModal` 批量导入触发多组竞态定时器；重复导入覆盖用户已有笔记；缺少文件大小上限校验 | 批量导入改为汇总完成后统一回调关闭；重复指纹导入时保留用户原有自定义笔记、收藏状态与封面，仅更新图谱结构；加入 20MB 单文件上限保护 | 一次拖入 5 份文件无竞态；重复导入不丢笔记 |
| W1-8 | 仅支持 `.json`，不支持 ComfyUI 社区最常用的 PNG/WebP 成果图导入 | 新增浏览器端零依赖 `comfyImageExtractor.ts`：解析 PNG `tEXt`/`iTXt` 块（`workflow` / `prompt`）及 WebP 元数据；导入时自动提取工作流 JSON **并将原图入库自动设为封面** | 拖入 ComfyUI 生成的 PNG/WebP 成果图直接生成完整工作流 + 封面 |
| W1-9 | `proposalValidator.ts` 对 `MODIFY_WORKFLOW_GRAPH` 校验偏弱 | 补强节点 ID 唯一性、连线起止节点有效性及防异常清空节点检查 | 畸形改写提案在应用前被自动清洗或拦截 |

### 1.4 Agent 通信负载瘦身与按作用域持久化会话
| 编号 | 问题 | 改造方案 | 验收标准 |
| :--- | :--- | :--- | :--- |
| W1-10 | 前端每次发消息全库 `JSON.parse` + 上传最多 24 份完整 Raw JSON，库大时卡顿且易撞 16MB 上限 | 前端 `buildWorkspaceCatalog` 缓存按 `updatedAt` 索引的轻量摘要，仅对变更项解析；`buildPeerWorkflows` 在服务端 SQLite 模式下跳过全量 Raw JSON 上传，由服务端工具直读本地 `WorkspaceRepository` 按需水合；IndexedDB 模式下仅在明确需要跨流对比/巡检时按需精简上传 | 30+ 工作流库发消息无 UI 卡顿，请求体大幅瘦身 |
| W1-11 | 对话历史仅存内存，刷新丢失；切换工作流时历史上下文串扰 | 按作用域（`library` 全局 / `workflow:<id>` 单流）将对话持久化到 `localStorage`（带容量裁剪与自动清理），切流时自动切换对应会话上下文并保留清空/切换能力 | 刷新页面不丢对话；工作流 A 与 B 对话互不污染 |

---

## 三、Wave 2：ComfyUI 垂直体验跃升（P1 规划）

1. **多模态视觉排障**：支持在副驾附加素材池图片或粘贴报错截图，调用多模态模型结合当前工作流参数联合定位故障原因。
2. **核心巨型组件拆层**：将 `AgentCopilotDrawer.tsx`（2,111 行）拆分为 `artifacts/` 卡片目录与抽屉容器；将 `comfyDomainExecutor.ts` 按诊断/改写/模板构建分模块解耦。
3. **推演视图（`ComfySimulation`）联动**：Agent 诊断出的故障节点或改写影响节点在推演模式中同步高亮。

---

## 四、Wave 3：多运行时统一与评测体系（P2 规划）

1. **全量路由对齐 `AGENT_RUNTIME=python-proxy`**：在代理模式下统一透传 `/registry`、`/prompts/*`、`/skills/*`、`/traces*` 与 `/api/llm/*`，消除 Node/Python 分脑。
2. **`OpenCodeAgentAdapter` 治理接入**：统一消费 `PromptRegistry`、`SkillRegistry` 与多轮会话复用。
3. **基于 Trace Replay 的回归评测集（Eval Suite）**：将典型 Trace 固化为 Golden Cases，修改 Prompt/Skill 后一键回归校验。

---

## 五、当前执行状态

- [x] 全栈代码审计与计划文档沉淀
- [x] **Wave 1（W1-1 ~ W1-11）全量改造已完成，并通过编译、类型检查与 5 项核心端到端验证**
- [x] **Wave 2（多模态视觉排障 / `AgentCopilotDrawer` 拆层为 `ArtifactCards` / 推演视图与子图聚光联动）已完成并通过编译、类型检查与自动化验证**
- [x] **Wave 3（`python-proxy` 全量路由透传 / `OpenCodeAgentAdapter` Prompt·Skill·会话复用治理 / Trace-Replay Golden Eval 回归评测套件）已完成并通过编译、类型检查与端到端验证**
