# FlowLens Agent OpenCode 切换与工具桥实施计划

- **日期**：2026-12-11
- **依据**：`docs/OPENCODE_REFERENCE_VISUNA_EVALUATION.md`、`docs/AGENT_RUNTIME_ARCHITECTURE_AND_SWITCH.md`
- **决策**：Pi 继续作为默认运行时；OpenCode 作为可选深度推理运行时。**Visuna 仅作机制参考，不照搬其生产架构。**
- **本轮目标**：先把“切换 OpenCode 不降级、不失控”做扎实，再接入只读 MCP 工具桥。

---

## 1. 目标与非目标

### 目标

1. OpenCode 切换后，**确定性 ComfyUI 工作流**（体检/对比/导览/控制面/创建/改写/分组/绑定/装机清单）与 Pi 等价；
2. OpenCode 只拥有**只读工具**能力，所有写操作仍由 FlowLens 提案系统控制；
3. 同一 `library` / `workflow:<id>` 作用域的 OpenCode 会话**串行执行**，不交叉污染；
4. 每次 OpenCode 调用可在 FlowLens Trace 中关联 `traceId / opencodeSessionId / workspaceRoot / model`；
5. 运行时不可用时**显式失败**，不静默切换、不写坏数据；
6. 有真实可执行的 OpenCode 配置与健康检查，不依赖 prompt 自觉。

### 非目标

- 不把 Pi 删除或替换为默认；
- 不让 OpenCode/MCP 直接写 SQLite 或工作流文件；
- 不做 IndexedDB 回退；
- 不在本轮实现 token 级流式输出（P2）；
- 不做多用户/多租户隔离（当前单用户服务端）。

---

## 2. 目标架构

```text
Browser
  → FlowLens Node Server
      → Agent Router / Runtime Registry
          ├─ Pi Embedded（默认，完整 ReAct + 工具 + 提案）
          └─ OpenCode（可选）
               ├─ 确定性 ComfyUI 快路径（与 Pi 共享）
               ├─ OpenCode Agent（只读 MCP 工具）
               │    └─ flowlens-tools (stdio MCP Server)
               │         └─ FlowLens Read API（HTTP，只读）
               └─ 结构化结果 → FlowLens 提案/文本
```

**数据所有权**：SQLite 是唯一事实源；MCP 只读；写操作只经 FlowLens 服务端校验 + 前端提案。

---

## 3. Phase 1（P0）：OpenCode 运行时硬化

### 1.1 受限 OpenCode Agent 配置（已实现）

项目级 `opencode.json`：

- 自定义 primary agent `flowlens-copilot`；
- `permissions` 规则默认 `deny`，仅放行 `flowlens-tools_*` MCP 工具；
- 会话创建时再次下发同样语义的 per-session `permissions`，作为第二道保险；
- `steps: 6`；
- 注册 `flowlens-tools` local MCP server（stdio，`node --import tsx server/mcp/flowlensMcpServer.ts`）。

验收：

- OpenCode 启动后 `opencode debug agents` / `GET /api/agent` 能看到 `flowlens-copilot`；
- 该 agent 无法执行 shell/edit/write；
- MCP 工具可被调用。

### 1.2 作用域串行队列

`OpenCodeAgentAdapter` 增加 per-scope Promise 队列：

- scope key：`workflow:<id>` / `library`；
- 同一 scope 串行，不同 scope 可并行；
- 请求取消不破坏队列；
- session 过期/404 自动重建。

验收：

- 同一工作流并发两个任务不会交叉会话；
- 两个不同工作流可并行。

### 1.3 Workspace 锚定（已实现）

- 新增 `OPENCODE_WORKSPACE_ROOT`（默认项目根目录）；
- `POST /api/session` 时传 `location.directory`；
- session 标题包含 `FlowLens <scope> <requestId>`；
- Trace 记录 `workspaceRoot`。

验收：

- OpenCode 会话加载到 FlowLens 项目的 `opencode.json` / MCP；
- Trace 能看到 workspace root 与 session id。

### 1.4 Trace 关联

- `opencode.session` span 输出 `opencodeSessionId`、`workspaceRoot`、`reusedSession`、`flowlensTraceId`；
- `opencode.session_message` span 输出 provider/model/session；
- 失败时 span 记录 HTTP 状态与错误。

验收：

- 从 Trace 能定位到 OpenCode 会话；
- session 复用/新建可区分。

### 1.5 模型与 Provider 前置校验

- 请求前解析 `providerId + model`；
- 未知/未配置 provider 明确报错，不再仅凭模型名猜测；
- 支持 `OPENCODE_PROVIDER_ID` 覆盖自定义 provider；
- 前端 Provider 选择优先已配置项（已完成）。

### 1.6 运行时健康与回滚

- `capabilities.agent.llmReady` 反映 OpenCode `/session` 可用性；
- 设置页明确显示 `OpenCode 未就绪（图谱工具链可用）`；
- OpenCode 失败不自动切 Pi；用户显式修改 `AGENT_RUNTIME` 并重启。

---

## 4. Phase 2（P1）：只读 MCP 工具桥（已实现）

新增：

- `server/mcp/flowlensTools.ts`：只读工具定义与 HTTP Read API 客户端；
- `server/mcp/flowlensMcpServer.ts`：stdio MCP server，注册 `flowlens-tools`。

| MCP 工具 | 能力 | 底层 |
| :--- | :--- | :--- |
| `search_workflows` | 按关键词/模型检索工作流摘要 | GET `/api/v1/storage/workflows/summaries` |
| `get_workflow_graph` | 返回节点/连线/分组/参数摘要 | GET `/api/v1/storage/workflows/:id` + 本地解析 |
| `inspect_node_neighborhood` | 给定节点上下游 1-3 跳 | 同上 |
| `read_workflow_note` | 读取工作流 Markdown 备忘 | GET `/api/v1/storage/workflows/:id/notes` |
| `list_workflow_assets` | 列出关联素材元数据（不含 dataUrl） | GET `/api/v1/storage/workflows/:id/assets` |
| `extract_workflow_bom` | 提取模型/自定义节点依赖（BOM） | GET `/api/v1/storage/workflows/:id` + 本地解析 |

约束：

- MCP 进程只走 **FlowLens HTTP Read API**，不直接打开 SQLite；
- 不提供任何写工具；
- 不接收任意文件路径/命令；
- 超时、大小上限、错误结构化返回；
- `FLOWLENS_BASE_URL` 默认 `http://127.0.0.1:3000`，`FLOWLENS_ACCESS_TOKEN` 可选。

验收：

- OpenCode 自动调用 MCP 工具读取工作区（已在真实 OpenCode v2.2.6 验证：`flowlens-tools_search_workflows` 成功返回）；
- 工具调用出现在 OpenCode 会话消息中；
- 无写操作路径。

---

## 5. Phase 3（P2）：流式与评测对齐

1. [x] OpenCode `session.text.delta` → `delta_text` 真流式（SSE + 轮询回退，`OPENCODE_STREAMING` 可关闭）；
2. [x] `session.tool.*` / `session.usage.updated` → Trace Span（`opencode.tool_call` / `opencode.tool_result` / `opencode.usage` / `opencode.stream`）；
3. [ ] 同一批 Golden Eval 用例跑 Pi / OpenCode，输出基线对比（工具已实现：`npm run eval:runtimes`）；
4. [x] 长任务超时/取消策略（SSE 超时 → 轮询回退；中止 → `/interrupt`）；
5. [ ] OpenCode session 级并发压测（通用 `KeyedSerialQueue` 压测已加入 `agent_streaming.test.ts`，真实 OpenCode 压测待做）。

> 通用流式分层见 `docs/ADR_002_AGENT_STREAMING_TRANSPORT.md`：SSE 解析、异步队列、中性事件、文本 gate、OpenCode 事件源可被其他 Agent 产品复用。

### Golden Eval 对比命令

```bash
# 同一批内置用例分别跑 Pi 与 OpenCode
npm run eval:runtimes

# 指定运行时 / 用例
EVAL_RUNTIMES=pi-embedded,opencode \
EVAL_CASE_IDS=builtin_guided_tour,builtin_preflight_conflict \
npm run eval:runtimes
```

- Pi 需要正常的 LLM Provider Key；
- OpenCode 需要 `OPENCODE_SERVER_URL` 与 `flowlens-copilot`；
- 产物：`.flowlens-dev/eval/agent-eval-<timestamp>.json`（含两份 summary + 对比结果）。

---

## 6. 风险与对策

| 风险 | 对策 |
| :--- | :--- |
| OpenCode API 版本漂移 | 固定 `opencode --version`；启动时检查 `/session`；契约测试 |
| Prompt 不是安全边界 | `opencode.json` 显式 deny shell/edit/write；MCP 只读 |
| MCP 进程生命周期 | 健康检查 + 启动超时 + stderr 日志 |
| 密钥泄漏 | MCP 不接触 LLM Key；FlowLens 只提供只读 API |
| 双写数据库 | 禁止 MCP 直接访问 SQLite；所有写操作回路 FlowLens |
| 并发会话污染 | per-scope 队列 |
| 静默降级 | 任一步失败显式报错；不回退 Pi |
| 大库上下文过大 | 工具按需读取；不把全部 rawJson 塞进 prompt |

---

## 7. 验收命令

```bash
npm run lint
npm test
npm run build
npm start
```

本地临时目录默认 `.flowlens-dev/tmp`（已在 `.gitignore` 中忽略）；如系统盘空间不足，可用 `FLOWLENS_TMP_DIR=D:/FlowLensTmp` 覆盖。`scripts/run-with-local-temp.mjs` 会把 `TEMP/TMP/TMPDIR` 固定到该目录后再启动 tsx / Vite / tsc。

OpenCode 验收：

```bash
opencode serve --port 4096
opencode debug agents   # 应看到 flowlens-copilot
```

FlowLens：

```bash
AGENT_RUNTIME=opencode
OPENCODE_SERVER_URL=http://127.0.0.1:4096
OPENCODE_AGENT=flowlens-copilot
npm start
```

必须通过：

1. `/api/v1/system/capabilities` → `activeRuntime=opencode`；
2. 结构化任务不出错且返回预期 artifact/proposal；
3. 自由问答可返回文本；
4. 同一 workflow 并发请求串行；
5. Trace 中可关联 session；
6. 无 shell/edit/write 工具调用。

---

## 8. 当前执行状态

1. [x] 本计划文档（本文件）
2. [x] Phase 1.1 受限配置 + 1.2 队列 + 1.3 workspace + 1.4 trace
3. [x] Phase 1.5/1.6 健康与错误（`getAvailabilityDetail` + 设置页原因）
4. [x] Phase 2 只读 MCP Server（真实 OpenCode v2.2.6 + FlowLens Read API 验证）
5. [x] 回归测试与文档更新

后续（Phase 3）：OpenCode SSE 真流式、工具/usage Span、Pi/OpenCode Eval 对齐。
