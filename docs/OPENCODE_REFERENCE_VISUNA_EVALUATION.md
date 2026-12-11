# OpenCode Agent 参考评估：Visuna 能借鉴什么，不能照搬什么

- **评估对象**：`D:\WorkSpace\WorkSpaceForAI\Visuna`（2026-11 实际落地的 OpenCode Agent 项目）
- **评估目的**：判断 Visuna 对 FlowLens Agent 体系 / OpenCode 切换的参考价值
- **评估性质**：仅作为参考与机制样本，**不是生产蓝图，不直接照搬**
- **评估方式**：静态代码与文档审查；未在本次评估中重新运行 Visuna 端到端
- **结论先行**：Visuna 在 **OpenCode HTTP 编排 + MCP 工具桥 + 会话锚定** 上值得借鉴；在 **安全边界、状态持久化、并发、数据所有权** 上不能照搬。

---

## 1. Visuna 实际做了什么（已核实）

```text
Web / scripts/agent_run.py
  → Visuna server POST /api/rd/agent/run
  → server/agent/runner.ts
  → OpenCode HTTP API
       POST /session（location.directory 锚定 Visuna 项目）
       POST /session/:id/prompt
       GET  /session/:id/message（轮询 idle）
       GET  /api/event（SSE，按 sessionID 分发）
  → OpenCode 通过 visuna-rd MCP 调用领域工具
       rd_extract_dna / rd_derive_shots / rd_trial_shoot
  → 工具结果落 .runtime
  → runner 提取 final_json，回流到 R&D 会话
```

关键文件：

| 文件 | 机制 |
| :--- | :--- |
| `Visuna/opencode.json` | 注册 `visuna-rd` stdio MCP server |
| `Visuna/server/agent/config.ts` | OpenCode Base URL + HTTP Basic 认证 |
| `Visuna/server/agent/runner.ts` | 建会话、发 prompt、轮询、提取 final JSON |
| `Visuna/server/agent/opencode-events.ts` | 订阅 OpenCode 全局 SSE，按 sessionID 分发 |
| `Visuna/server/mcp/server.ts` | stdio MCP Server，暴露 3 个 RD 工具 |
| `Visuna/docs/tech/server-architecture.md` | 架构与三条实测铁律 |
| `Visuna/docs/change-timeline.md` | 端到端实测记录（2 次真实探索） |

Visuna 已验证的关键经验：

1. **不要 spawn `opencode run` CLI**，走官方 HTTP API；
2. **建会话必须传 `location.directory`**，否则加载不到项目的 `opencode.json` / MCP；
3. **请求体必须显式 UTF-8**，否则中文降级为 `?`；
4. **MCP 是比“让模型输出 call_tool JSON”更原生的工具桥**；
5. SSE 事件粒度可到工具调用、文本增量、token 用量。

---

## 2. 值得借鉴的机制（Adopt）

### 2.1 OpenCode HTTP 编排，而不是 CLI

Visuna 的 `runner.ts` 用 HTTP API 建会话、发 prompt、轮询/订阅结果。这比 FlowLens 当前 `OpenCodeAgentAdapter` 的单次 `POST /session/:id/message` 更完整：

- 明确的 session 生命周期；
- 可拿 sessionID 做跨系统追踪；
- 可用 SSE 替代长轮询；
- 可做中断、超时、恢复。

**对 FlowLens 的价值**：OpenCode Adapter 已有 session 复用，但缺少“会话 ID 进入 Trace / 可恢复 / 可中断”的完整生命周期。应补齐，而不是重写。

### 2.2 MCP 工具桥

Visuna 最有价值的不是“调 OpenCode”，而是 **把领域工具通过 MCP 暴露给 Agent**：

- 工具实现只有一份，HTTP 与 MCP 共用；
- Agent 不需要理解 FlowLens 内部函数签名；
- 工具入参有 zod schema，输出结构化；
- 工具白名单明确。

**对 FlowLens 的价值**：FlowLens 目前 OpenCode 自由问答没有 FlowLens 工具循环。MCP 是比“prompt 输出 call_tool JSON → 服务端代执行”更规范的方案。

但必须改造：

- **只读工具** 走 MCP（图检查、库检索、节点邻域、BOM、文本素材读取）；
- **写操作** 不让 MCP 直接改数据库；仍走 FlowLens 的可预览/可撤销提案；
- MCP 进程不直接打开 SQLite，而是调用 FlowLens 内部 API（带 scoped token），保证单一数据源。

### 2.3 会话锚定与项目上下文

`location.directory` 锚定项目根目录，是 OpenCode 加载项目级 `opencode.json` / MCP / AGENTS.md 的前提。

**对 FlowLens 的价值**：OpenCode 运行时必须锚定 FlowLens 项目目录（或一个受控 workspace），并在 Trace 中记录 `workspaceRoot`、`opencodeSessionId`、`flowlensTraceId` 的映射。

### 2.4 事件翻译与进度

Visuna 把 OpenCode 原始事件翻译成前端可消费的 `AgentProgressEvent`（started / tool / text / usage / done）。

**对 FlowLens 的价值**：FlowLens 已有 SSE 与 Trace Span，应该把 OpenCode 事件映射为：

- `opencode.session`
- `opencode.tool`
- `opencode.text`
- `opencode.usage`
- `opencode.error`

而不是只保留最终文本。

---

## 3. 不能照搬的部分（Reject / Adapt）

### 3.1 运行状态存内存

Visuna 的 `agentRuns` 是 `Map`，服务重启即丢；文档也明确标注为已知限制。

**FlowLens 不能照搬**：FlowLens 已有服务端 SQLite，Agent run / Trace / Eval 应持久化，至少能关联：

- `requestId`
- `opencodeSessionId`
- `workflowId` / scope
- 状态、开始/结束时间
- 最终提案/错误

### 3.2 MCP 进程直接写 `.runtime` 文件

Visuna 的 MCP 与主服务同时写 `.runtime` 文件，最后写者胜出，无锁。这对演示足够，对 FlowLens 不可接受。

**FlowLens 原则**：

- SQLite 是唯一事实源；
- MCP 只读，或通过内部 API 提交“待处理提案”；
- 禁止 MCP 直接写 `flowlens.db` / 工作流文件 / 素材文件；
- 所有写操作必须经过 FlowLens 的校验、事务、撤销协议。

### 3.3 安全边界依赖 Prompt

Visuna 在 prompt 中写“禁止读写文件、禁止执行命令”，但 `opencode.json` 没有看到权限配置。**Prompt 不是安全边界**：OpenCode 可能仍拥有 shell / edit / webfetch 等工具。

**FlowLens 必须**：

- 在 OpenCode 配置/Agent 定义中显式禁用不需要的工具；
- 只允许 MCP 白名单工具；
- MCP 进程运行在最小权限环境；
- 不把全局 `FLOWLENS_ACCESS_TOKEN`、LLM Key、数据库路径透传给 Agent；
- 对 workflowNote / text asset 等用户可控内容做“数据区”隔离，防提示词注入。

### 3.4 单一 agent 作用域与无并发锁

Visuna 每次探索是一个独立 session，语义简单；FlowLens 有 `library` / `workflow:<id>` 多作用域，且允许并发任务。

**FlowLens 需要**：

- 每个 scope 一个 session；
- 同一 scope 串行队列；
- 不同 scope 可并行；
- session 过期/404 自动重建；
- 任务取消与 session 取消分离。

### 3.5 写死的模型 Provider

Visuna 默认 `magpie/zcode/GLM-5.3-Flash`。FlowLens 不能写死：

- 必须映射前端选择的 provider/model；
- OpenCode 服务端未配置对应 provider 时提前失败；
- 支持 `OPENCODE_PROVIDER_ID` 覆盖自定义 provider。

### 3.6 轮询为主、SSE 为辅

Visuna 以轮询 `GET /session/:id/message` 判定完成，SSE 是升级项。FlowLens 已经是 SSE 优先，不应退回轮询主路径；应保留轮询作为 SSE 失败兜底。

---

## 4. 与 FlowLens 的差距分析

| 维度 | Visuna | FlowLens 当前 | 结论 |
| :--- | :--- | :--- | :--- |
| OpenCode 编排 | HTTP API + session + 轮询/SSE | HTTP API + session 复用 + 最终结果 | FlowLens 需补 SSE/生命周期/Trace |
| 工具桥 | MCP 原生工具 | 无（仅确定性快路径） | 应引入只读 MCP |
| 写操作 | 工具直接写 `.runtime` | 确定性提案 + 前端应用/撤销 | FlowLens 更安全，保持 |
| 状态持久化 | 内存 | SQLite + Trace | FlowLens 更成熟，保持 |
| 并发 | 单次探索 | 多 scope、多并发 | FlowLens 需加锁 |
| 安全 | Prompt 约束 | 访问口令 + 服务端校验 | FlowLens 更强，但 OpenCode 侧仍需权限硬化 |
| 可观测 | SSE 事件 + 日志 | Trace/Eval + Span | FlowLens 更强，需把 OpenCode 事件接进 Span |
| 模型选择 | 写死默认模型 | 多 provider + 前端选择 | FlowLens 更强，需映射到 OpenCode |

---

## 5. 对 FlowLens 的专业建议（按优先级）

### P0：先保证“切换不降级”

已做：

- OpenCode 先走共享确定性工作流快路径；
- Provider 显式映射；
- Profile 偏好不再被改写；
- SSE LF/CRLF 兼容；
- 中止 Trace 修正。

还需：

1. **OpenCode 权限配置**：`opencode.json` 明确 allow/deny，禁止 shell/edit/webfetch，只允许 MCP；
2. **per-scope 串行队列**；
3. **OpenCode sessionID / workspaceRoot 写入 Trace**；
4. **健康检查**：`/session` 可用 + provider 可用性；
5. **回滚开关**：OpenCode 失败时可显式切回 Pi，不做自动静默切换。

### P1：只读 MCP Tool Bridge

建议首版 MCP 只暴露只读工具：

- `inspect_workflow_graph`
- `inspect_node_neighborhood`
- `search_workspace_workflows`
- `extract_deployment_bom`
- `read_workflow_text_assets`
- `match_workflow`（只返回候选，不写入）

MCP 进程通过 **内部 HTTP API + scoped token** 访问 FlowLens，不直接打开 SQLite。这样：

- 单一数据源；
- 权限可撤销；
- 所有读取有审计；
- 不破坏服务端校验。

### P1：写操作仍走 FlowLens 提案

不要让 MCP 直接 `saveWorkflow` / `bindAsset` / `deleteWorkflow`。写操作继续由：

- 确定性快路径生成 `WorkflowProposalAction`；
- 前端预览 → 应用 → 撤销。

如果未来要支持“OpenCode 自主写”，也只允许 MCP 提交 **pending proposal**（带 traceId / scope / 过期时间），由 FlowLens 校验后进入前端，不直接落库。

### P2：Streaming 与 Eval 对齐

- 把 OpenCode `session.text.delta` 转成 `delta_text`，实现 token 级流式；
- 把 `session.tool.*`、`session.usage.updated` 转成 Trace Span；
- 用同一套 Eval 用例对比 Pi / OpenCode 输出，确保切换有回归基线。

---

## 6. 专业结论

**Visuna 是一个合格的“OpenCode Agent 机制样本”，不是 FlowLens 的生产架构模板。**

可以借鉴：

- HTTP API 驱动的 session 生命周期；
- `location.directory` 锚定项目；
- MCP 作为领域工具桥；
- SSE 事件翻译；
- 不 spawn CLI、UTF-8、Basic Auth 等工程经验。

不能照搬：

- 内存态运行；
- MCP 直接写文件/数据库；
- Prompt 代替权限；
- 单作用域/无并发锁；
- 写死模型 Provider；
- 轮询主路径。

**对 FlowLens 最合理的路线**：

> **Pi 继续作为默认运行时；OpenCode 作为可选“深度推理 + MCP 只读工具”运行时；确定性工作流与所有写操作仍由 FlowLens 服务端控制。切换必须可回滚、可观测、可评测。**

这样既吸收 Visuna 的 OpenCode 落地经验，又不会把 FlowLens 的数据安全、撤销闭环和 SQLite 单一事实源让渡给一个外部 Agent。
