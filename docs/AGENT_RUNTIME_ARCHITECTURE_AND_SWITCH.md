# FlowLens Agent 运行时架构审查与 Pi → OpenCode 切换规范

- **日期**：2026-12-11
- **结论**：当前 Agent 分层与契约方向正确，Pi 是完整的默认运行时；OpenCode 已从“单一聊天转发”补齐为 **确定性工作流快路径 + 自由问答 + 只读 MCP 工具 + 作用域串行队列** 的可切换运行时，但仍不是 Pi 的 100% 等价实现（写入工具循环与 token 级流式仍在后续阶段）。切换前必须理解能力矩阵与限制。

---

## 1. 当前 Agent 分层

```text
React AgentCopilotDrawer / useProductAgent
  │  POST /api/v1/assistant/tasks (SSE)
  ▼
server/agent/agentRouter.ts
  ├─ profiles / registry / prompts / skills / tools
  ├─ traces / evals (development only)
  └─ runtime = AgentRuntimeRegistry (AGENT_RUNTIME)
       ├─ pi-embedded  → PiEmbeddedAgentAdapter
       ├─ opencode     → OpenCodeAgentAdapter
       └─ python-proxy → PythonProxyAgentAdapter
              │
              ├─ PromptRegistry (pi_copilot_core)
              ├─ SkillRegistry (渐进式披露)
              ├─ Domain Tools / deterministic ComfyUI workflows
              ├─ LLM Provider Registry (gemini / deepseek / glm / opencode / openai_compatible)
              └─ Trace / Eval Store
```

**规范点**：

- 前端只依赖 `WorkflowAssistRequest` / `BackendStreamEvent` 契约，不直接接触任何 Agent 或 LLM SDK。
- `IAgentRuntimeAdapter` 只暴露 `isAvailable / listProfiles / executeTask`，运行时切换由服务端 `AGENT_RUNTIME` 决定。
- Prompt / Skill / Tool / Trace / Eval 是跨运行时共享资产，不绑定 Pi。
- 结构化提案（`WorkflowProposalAction`）在前端统一预览、应用、撤销。

---

## 2. 运行时能力矩阵（当前实现）

| 能力 | Pi Embedded | OpenCode Serve | Python Proxy |
| :--- | :--- | :--- | :--- |
| 确定性 ComfyUI 工作流（体检/对比/导览/控制面/创建/改写/分组/绑定/装机清单） | ✅ 直接执行 | ✅ **已补：先走同一服务端快路径** | 由 Python 上游实现 |
| 自由问答 / 解释 / 标签建议 | ✅ ReAct + Skill | ✅ 单次结构化调用 | 由 Python 上游实现 |
| FlowLens 原子工具循环（最多 4 步） | ✅ | ⚠️ 只读 MCP 工具（`flowlens-tools`）；写操作仍走提案 | 由 Python 上游实现 |
| 流式输出 | ✅ 最终答复按段 SSE 输出（非模型 token 级） | ✅ `session.text.delta` → `delta_text`（JSON 信封由 gate 缓冲） | ✅ 透传 SSE |
| 结构化提案 | ✅ 全类型 | ✅ 快路径全类型；自由问答支持 FOCUS/NOTE/TAGS/OPEN | 由 Python 上游实现 |
| 多轮会话 | ✅ Prompt 内 conversationHistory | ✅ OpenCode 服务端 session 复用（30 分钟 TTL）+ per-scope 串行队列 | 由 Python 上游实现 |
| 工作区只读读取 | ✅ 原子工具 | ✅ `flowlens-tools` MCP（搜索/图结构/备忘/素材/BOM） | 由 Python 上游实现 |
| 权限隔离 | 服务端工具白名单 | ✅ 受限 agent + per-session deny-all + 只放行 `flowlens-tools_*` | 由 Python 上游实现 |
| 多模态图片排障 | ✅ | ✅ 图片以 file part 发送 | 由 Python 上游实现 |
| Trace | ✅ | ✅ | ✅（SSE 透传） |
| 模型选择 | Provider + Model | Provider 映射 + Model | 由 Python 上游实现 |

---

## 3. 已修复的运行时规范问题

1. **OpenCode 无确定性工作流**：之前 OpenCode 只做单次问答，体检/对比/创建/改写等结构化任务会退化为文本。现在 OpenCode 在调用模型前先执行 `executeServerComfyDomainTask`，与 Pi 共享同一套服务端领域工作流；唯一例外是附带图片的视觉排障，必须直达多模态模型。
2. **OpenCode 提案类型不全**：改用共享 `buildPiProposalActions`，统一处理 FOCUS / NOTE / TAGS / OPEN；确定性快路径仍可产出 CREATE / MODIFY / ASSIGN_GROUPS / LINK_ASSET 等完整提案。
3. **Provider 映射靠猜**：优先使用前端显式 `providerId` 映射（gemini→google、glm→zhipuai、deepseek→deepseek、openai_compatible→openai），支持 `OPENCODE_PROVIDER_ID` 覆盖自定义 provider；无模型时交给 OpenCode 服务端默认。
4. **Profile 选择被写回 Pi**：`getStoredPreferences` 不再把 `opencode-product-copilot` 强制改回 `pi-comfy-copilot`。
5. **`fast-structured-agent` 只是展示**：Pi 现在真正按 profile 执行——该档位单次模型调用、禁用工具循环；默认档位仍是 4 步有界 ReAct。
6. **默认 Provider 不可用**：前端 hydration 优先选择 `configured=true` 的 Provider，避免“默认 Gemini 未配 Key、DeepSeek 已配却仍发 Gemini”的 MISSING_API_KEY。
7. **SSE 跨运行时兼容**：客户端任务流与 Trace 流同时支持 `\n\n` 与 `\r\n\r\n`，并处理无尾部空行的最后一帧；Trace 流可携带访问口令。
8. **客户端中止 Trace 误记 completed**：`abort` 时 Trace 明确记录为 error / 客户端中止。
9. **运行时状态文案**：设置页区分“运行时已就绪 / OpenCode 未就绪 / Python 网关未就绪 / LLM 未配置”，并展示可用运行时列表。

---

## 4. 切换 OpenCode 的标准步骤

### 4.1 服务端配置

```bash
AGENT_RUNTIME=opencode
OPENCODE_SERVER_URL=http://127.0.0.1:4096
OPENCODE_AGENT=flowlens-copilot
OPENCODE_WORKSPACE_ROOT=D:/WorkSpace/WorkSpaceForAI/FlowLens
# `opencode serve` 启动时打印的本地口令（如服务端不要求认证可留空）
OPENCODE_SERVER_PASSWORD=
# 可选：自定义 OpenAI 兼容 Provider 在 OpenCode 中的 provider id
# OPENCODE_PROVIDER_ID=openai
```

要求：

1. `opencode serve` 已启动，`GET /api/session` 可访问；
2. 项目根目录存在受控 `opencode.json`，包含 `flowlens-copilot` 与 `flowlens-tools` MCP server；
3. OpenCode 服务端已配置好下列 provider/model（按实际使用选择）：
   - `google` / Gemini
   - `deepseek` / DeepSeek
   - `zhipuai` / GLM
   - `openai` / OpenAI 兼容
4. FlowLens 服务端在 `FLOWLENS_BASE_URL`（默认 `http://127.0.0.1:3000`）可访问，供 MCP 只读工具调用；
5. 重启 FlowLens 服务端（`AGENT_RUNTIME` 只在启动时读取）。

### 4.2 验收清单

1. `GET /api/v1/system/capabilities`：
   - `agent.activeRuntime === 'opencode'`
   - `agent.llmReady === true`
2. `GET /api/v1/assistant/profiles` 返回 `opencode-product-copilot`；
3. 前端设置页显示“运行时已就绪”，个人偏好中的 profile 不再被改回 Pi；
4. 结构化任务（体检 / 对比 / 导览 / 创建 / 改写 / 语义分组）通过快路径返回卡片 + 提案；
5. 自由问答能返回文本；OpenCode 可通过 `flowlens-tools` MCP 自动调用只读工具（搜索工作流/读图/备忘/素材/BOM）；
6. Trace 面板能看到 `workflow.comfy_fast_path` / `opencode.scope_queue` / `opencode.session` / `opencode.session_message`，并携带 `opencodeSessionId`、`workspaceRoot`；
7. 受限 Agent 无法执行 shell/edit/write；所有写操作仍需回到 FlowLens 提案；
8. 记住回滚方式：`AGENT_RUNTIME=pi-embedded` 后重启。

### 4.3 当前不承诺等价的能力

- OpenCode 的自由问答**写操作**仍走 FlowLens 提案；暂不提供“OpenCode 直接执行 FlowLens 原子写工具”的循环。
- OpenCode 已支持 token 级 `delta_text`；结构化 JSON 回复会先缓冲并输出解析后的 answer，避免展示原始 JSON。
- OpenCode 的 MCP 工具是**只读**的；不会直接打开 SQLite 或工作流文件。

---

## 5. 代码边界（避免以后继续混用）

| 关注点 | 权威位置 |
| :--- | :--- |
| 运行时选择 | `server/agent/hosts/flowlens/runtimeRegistry.ts`（`AGENT_RUNTIME`） |
| 统一任务契约 | `src/lib/backend/protocol.ts`（`WorkflowAssistRequest` / `BackendStreamEvent`） |
| 运行时接口 | `server/agent/hosts/flowlens/types.ts`（`FlowLensRuntimeAdapter`） |
| Prompt/Skill 治理 | `server/agent/packs/flowlens/registry/*` |
| 确定性 ComfyUI 工作流 | `server/agent/packs/flowlens/tools/comfyDomainExecutor.ts` + `tools/domain/*` |
| 模型 Provider | `server/llm/providerRegistry.ts` |
| Trace / Eval | `server/agent/hosts/flowlens/observability/*` |
| OpenCode Provider 映射 / 队列 / 会话 | `server/agent/hosts/flowlens/adapters/openCodeAdapter.ts` |
| OpenCode 受限 Agent 配置 | `opencode.json`（`flowlens-copilot`） |
| 只读 MCP 工具桥 | `server/mcp/flowlensTools.ts` + `server/mcp/flowlensMcpServer.ts` |
| Pi Profile 语义 | `server/agent/hosts/flowlens/adapters/piEmbeddedAdapter.ts` + `server/agent/packs/flowlens/reactSchemaAndContext.ts` |

---

## 6. 后续建议

| 优先级 | 事项 | 验收 |
| :--- | :--- | :--- |
| ✅ | OpenCode 只读 MCP Tool Bridge（已实现） | `flowlens-tools` 搜索/图结构/备忘/素材/BOM 可被 OpenCode 调用 |
| ✅ | OpenCode per-scope 串行队列（已实现） | 同一工作流并发提问不会交叉污染 session |
| ✅ | 受限 Agent + 会话级权限（已实现） | shell/edit/write 均被 deny |
| ✅ | OpenCode token 级 SSE（已实现） | `delta_text` 增量 + 轮询回退 + JSON gate |
| P2 | Provider 可用性校验 | 选择 Gemini 但 OpenCode 未配置 google 时，设置页提前提示而不是任务失败 |
| P2 | 运行时切换 UI（可选） | 仍要求服务端重启，不在浏览器内热切数据库/运行时 |
