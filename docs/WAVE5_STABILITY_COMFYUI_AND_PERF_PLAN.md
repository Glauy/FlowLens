# FlowLens Wave 5：稳定性根治、本机 ComfyUI 联动与性能架构升级计划

> **文档定位**：本计划基于 Wave 1 ~ Wave 4 之后的 5.25 万行全仓深度审查沉淀，聚焦 **P0（真实功能缺陷与生产稳健性根治）** 与 **P1（本机 ComfyUI 真核验、API 导出、首屏拆包与画布性能、代码瘦身与集成测试基线）**，并保留 P2 作为 Wave 6 演进规划。

---

## 一、P0：真实缺陷、稳定性与依赖安全根治

| 编号 | 痛点与根因 | 实施方案 | 验收标准 |
| :--- | :--- | :--- | :--- |
| **W5-P0-1** | **Agent 声明式改参遇到布尔开关参数类型失真**：`PI_REACT_RESPONSE_SCHEMA` 将 `paramPatches[].newValue` 声明为字符串，`applyValidatedParamPatches` 仅做了数值强转，未还原布尔值，易向布尔槽位写入字符串 | 在 `applyValidatedParamPatches` 补齐布尔值安全强转（`'true'`/`'false'`/`1`/`0`）、非法类型拦截与单值长度保护，并导出该函数纳入自动化单测 | 修改布尔开关节点时精准写入 `boolean`，非法值自动跳过且有单测覆盖 |
| **W5-P0-2** | **全站缺少 React 错误边界（ErrorBoundary）**：畸形工作流 JSON 或异常渲染直接引发全页白屏 | 新增通用 `ErrorBoundary` 组件（支持局部重试、一键返回工作流库、复制诊断摘要），覆盖应用根视图、画布区与 AI 副驾抽屉 | 任意子视图抛错均可优雅降级恢复，不白屏 |
| **W5-P0-3** | **SQLite 锁等待与文件原子写入缺口 + 语义整理未透传断连取消**：未设 `busy_timeout`，文件直写中断易留残文件；`/api/llm/organize-workflow` 未将 `AbortSignal` 传给底层模型 | 开启 `PRAGMA busy_timeout = 5000`；工作流/笔记/素材写盘改用「同目录临时文件 + 原子重命名」；语义整理路由监听断连并透传 `AbortSignal` 至 LLM 网关 | 并发写入稳定不报锁冲突，取消语义整理立即终止上游模型请求 |
| **W5-P0-4** | **传递依赖高危告警（`ws@8.22.1`）+ 服务端基础安全头与优雅停机缺失** | 升级受影响依赖消除审计告警；Express 禁用 `x-powered-by` 并配置全站基础响应头（`X-Content-Type-Options: nosniff`、`Referrer-Policy`）；监听 `SIGTERM`/`SIGINT` 优雅关闭服务与 SQLite 连接 | 依赖审计高危归零；全站响应头规范；停机干净释放数据库句柄 |

---

## 二、P1：本机 ComfyUI 联动、首屏与画布提速、减债与集成测试

| 编号 | 痛点与根因 | 实施方案 | 验收标准 |
| :--- | :--- | :--- | :--- |
| **W5-P1-1** | **缺少本机 ComfyUI 实时环境核验 & API Prompt 格式导出**：环境预检纯靠静态猜测；工作流仅支持导入 API 格式而不支持导出 | 新增服务端受控连接器（`/api/v1/comfyui/status`、`/api/v1/comfyui/verify-workflow`，严格限定只读 `/object_info` 与 `/system_stats` 并永久阻断云元数据地址）、新增第 10 个 Agent 原子工具 `verify_local_comfyui_env`、设置页新增本机 ComfyUI 连接探测、工作流信息栏新增「本机真核验」；前端新增 `convertComfyWorkflowToApiPrompt` 并在阅读页顶栏提供「导出 API 格式」 | 填好本机地址即可核对真实已装/缺失节点与模型，一键导出标准 ComfyUI API Prompt JSON |
| **W5-P1-2** | **首屏单包过重 + 超大图画布重渲染偏多**：全仓无 `React.lazy` 与 Vite 分包，`NodeView` 未使用 `React.memo` | 对设置弹窗、Trace 面板、Registry 面板、导入弹窗、阅读视图启用 `React.lazy` + `Suspense`；在 `vite.config.ts` 配置合理 `manualChunks`；为 `NodeView` 接入 `React.memo` 隔离非相关重渲染 | 构建产物按供应商与功能拆包清晰，画布交互更跟手 |
| **W5-P1-3** | **僵尸重复目录残留 + 超大单体持续减债**：`src/services/comfyEngine/` 与 `src/lib/comfyEngine/` 完全重复且零引用 | 彻底删除确认零引用的 `src/services/comfyEngine/`；抽离画布几何/高亮辅助模块 `graphCanvasUtils.ts` 降低单体复杂度 | 零死代码残留，编译与类型检查全绿 |
| **W5-P1-4** | **Agent ReAct 观察上下文无预算上限 + SQLite 工作区缺少副驾会话持久化** | 在 `piEmbeddedAdapter.ts` 新增观察结果字符预算裁剪（单条 <= 3,600 字、总计 <= 14,000 字）防止多步 Token 滚雪球；SQLite 新增 `agent_sessions` 表及 `/api/v1/storage/agent-sessions/:scopeKey` 接口，与前端 `agentSessionStore` 双向同步 | 长工具返回不再撑爆后续步数；SQLite 模式下副驾对话随工作区持久化 |
| **W5-P1-5** | **自动化测试仅覆盖纯函数，缺少 SQLite 仓储与核心接口集成测试** | 扩展 `tests/core.test.ts` 并新增 `tests/integration.test.ts`，覆盖布尔改参、API 导出往返、上下文预算裁剪、ComfyUI 地址安全拦截、SQLite 真实 CRUD / 原子写盘 / 备份还原 / 越界路径防护与会话持久化 | `npm test` 覆盖全部核心链路并秒级全绿 |

---

## 三、P2（留作 Wave 6 长期护城河规划）

- **工作流轻量版本历史与节点/参数级 A/B Diff 对比**（支持任意历史点一键回滚）。
- **素材池智能整理闭环**（批量导入出图按元数据自动归属工作流 + 未引用孤立素材一键扫描清理）。
- **自包含工作流归档包（`.flowlens.zip`）**（打包工作流 JSON、参考图、Markdown 笔记与装机清单便于跨团队分享）。

---

## 四、实施状态追踪

- [x] 全仓 5.25 万行深度复审与 Wave 5 计划文档沉淀
- [x] W5-P0-1：Agent 声明式改参布尔/类型安全修复
- [x] W5-P0-2：全站分层 React ErrorBoundary 故障恢复
- [x] W5-P0-3：SQLite 忙等待、磁盘原子写入与语义整理断连取消透传
- [x] W5-P0-4：升级 `ws` 消除依赖高危告警 + Express 基础安全头与优雅停机
- [x] W5-P1-1：本机 ComfyUI `/object_info` 真核验连接器 + Agent 工具 + ComfyUI API Prompt 导出
- [x] W5-P1-2：首屏 `React.lazy` / Vite 分包 + `NodeView` 渲染隔离优化
- [x] W5-P1-3：清理僵尸目录 `src/services/comfyEngine` + `LocalComfyVerifyCard` 独立组件解耦
- [x] W5-P1-4：ReAct 上下文观察预算控制 + SQLite 工作区级副驾会话持久化
- [x] W5-P1-5：核心单测扩充 + SQLite 与接口端到端集成测试基线
