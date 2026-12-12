# ADR-003：增加 Agent Governance Kit，Workflow 作为一等资产

- **状态**：已接受（Accepted）
- **日期**：2026-12-13
- **决策人**：产品 / 工程
- **影响范围**：`packages/agent-governance`（新增）、`server/agent/packs/flowlens`、`server/agent/hosts/flowlens`、`src/lib/backend`、Agent UI、未来 Agent 产品

---

## 1. 背景

FlowLens 当前已经具备三层结构：

```text
Host → Product Pack → Agent Core
```

Core 提供运行时、会话、事件、流式、基础 registry；Host 提供存储、鉴权、HTTP/SSE；FlowLens Pack 提供 ComfyUI 工具、Prompt、Skill、提案映射与确定性快路径。

实际运行中暴露出五个结构性问题：

1. **Workflow 没有成为资产**：体检、导览、对比、创建、改写等固定流程散落在 `comfyDomainExecutor` 的 switch 和各个 handler 中，没有统一 schema、阶段、门禁与完成条件。
2. **Skill/Prompt 机制在 Pack 内**：`promptRegistry`、`skillRegistry`、override store、registry API 都在 FlowLens Pack 内，未来产品需要复制。
3. **Tool 双目录**：Pi 原生工具与 OpenCode MCP 工具是两套定义，名称、参数、实现不一致；Skill 引用的是 Pi 工具名。
4. **失败不闭合**：非法 taskType/profile/model/paramPatch 会静默降级或落入自由 ReAct，与“固定流程必须显式失败”冲突。
5. **没有 Task State**：聊天记录是 UX，不是执行事实；没有任务阶段、审批记录、完成校验与生产审计。

参考项目 `china-workflow-agent` 证明了两件事：

- Workflow / Skill / Reference / Template / Task State 的分层是有效的；
- 但指令驱动模式没有程序级状态机保证，不能直接作为 FlowLens 的执行引擎。

因此需要增加一层通用的 Agent Governance Kit，把“固定流程 + 专业能力”变成可校验、可执行、可审计的资产。

---

## 2. 决策

### 2.1 新增 `packages/agent-governance`

新增一个业务无关的治理层，位于 Core 与 Product Pack 之间：

```text
Host → Product Pack → Agent Governance Kit → Agent Core
```

它负责的是 **控制面**：

- Workflow schema / engine；
- Skill 格式 / loader / progressive disclosure；
- Prompt registry / versioning / contract lock；
- Task State / Gate / Completion；
- Artifact / Action envelope；
- Trace / Span / Audit / Eval；
- Capability 声明与校验；
- 产品/Workflow/Skill/Prompt 版本与发布元数据。

它**不负责**：

- Tool Manifest、工具执行器、MCP 适配器；
- 模型客户端、HTTP/SSE、SQLite；
- 具体产品业务内容。

Tool 实现与适配器属于 Agent Core / Tooling；Governance 只以 capability 的形式引用它们。

### 2.2 Workflow 作为一等资产

Workflow 使用声明式定义：

- 阶段、依赖、并行、重试；
- 门禁（context / user_confirm / cost / quality / destructive / permission）；
- 完成条件（阶段、Artifact、检查、审批）；
- 需要的 context / capability / tool / skill / prompt；
- 版本与评测用例。

Workflow Definition 是数据；阶段处理器是代码/工具；LLM 只用于有界语义步骤。

### 2.3 Skill 使用 `SKILL.md` 格式

Skill 采用 Markdown + frontmatter：

- `id` / `version` / `description`；
- `triggers`；
- `capabilities`（不是具体工具名）；
- `references`；
- `output`；
- `quality`；
- 正文：Purpose / Preconditions / Method / Quality Criteria / Output / References。

Skill 不拥有 Workflow 顺序，不保存易变事实。

### 2.4 Tool 边界：Governance 只管 capability

Governance 不定义 Tool Manifest，也不生成 MCP/HTTP 适配器。

Governance 只负责：

- 定义稳定的 capability 名称；
- Workflow / Skill 声明 `requires`；
- Pack 加载与路由时校验 capability；
- 能力不足时明确拒绝或路由。

Tool Manifest、JSON Schema、执行器与 Pi/MCP 适配器属于 Agent Core / Tooling。这样工具可以独立演进，不会把产品治理层变成工具 SDK。

### 2.5 Workflow-first 路由与失败闭合

路由优先级：

1. 固定 Workflow；
2. Workflow 组合（Workflow-as-Tool）；
3. 有界 Agent Loop；
4. 明确失败/询问。

规则：

- 结构化任务缺少上下文 → `needs_input`，不落自由 ReAct；
- 非法 task/profile/model → 明确错误，不回退默认；
- 参数补丁全部失败 → 明确失败；
- 运行时能力不足 → 路由或拒绝，不运行到一半才提示切换。

### 2.6 通用 Artifact / Action 信封

通用层只定义信封：

```ts
interface AgentArtifactEnvelope {
  kind: string;
  schemaVersion: string;
  title?: string;
  payload: unknown;
}

interface AgentActionEnvelope {
  type: string;
  schemaVersion: string;
  risk: 'low' | 'medium' | 'high' | 'costly';
  requiresConfirmation: boolean;
  payload: unknown;
}
```

FlowLens 的 `preflight_audit`、`guided_tour`、`MODIFY_WORKFLOW_GRAPH` 作为产品 payload，保留在 FlowLens Pack / UI。

### 2.7 Task State 独立于聊天记录

新增 `AgentTask`：

- workflow / version / stage / status；
- artifacts / proposals / approvals / checks；
- error；
- version provenance；
- createdAt / updatedAt。

聊天记录继续作为 UX 持久化；Task 作为执行事实与审计记录。

---

## 3. 后果

### 正面

- 固定流程可声明、可校验、可测试、可审计；
- Skill/Prompt/Tool 可跨产品复用；
- Pi/OpenCode/Python 共享同一套能力契约；
- 失败闭合，不再静默生成错误结果；
- 未来产品只需提供 Pack + Host + UI，不复制 Agent 机制；
- 文档、注册表、能力矩阵可以由 schema 生成/校验，减少漂移。

### 代价

- 需要先定义 schema 与迁移现有逻辑；
- Workflow 引擎需要新增开发与测试；
- 现有 `comfyDomainExecutor`、`skillRegistry`、`promptRegistry`、MCP 工具需要逐步迁移；
- 短期内会有“旧路径 + 新路径”并存；
- 需要严格的版本兼容与迁移策略。

---

## 4. 备选方案

| 方案 | 结果 | 不采用原因 |
| :--- | :--- | :--- |
| 把所有治理逻辑放进 Agent Core | Core 膨胀，所有产品被迫接受 Workflow 引擎 | Core 应保持运行时最小化 |
| 继续把 Workflow 硬编码在 FlowLens Pack | 无法复用、无法测试、无法审计 | 与多产品目标冲突 |
| 完全采用指令驱动 Workflow | 依赖模型遵守指令，无程序级保证 | 与固定流程/门禁/成本要求冲突 |
| 引入 Temporal / BPMN 引擎 | 能力过重，部署复杂 | 当前只需要 Agent 任务编排 |
| 只做文档规范，不做引擎 | 仍然会漂移 | 固定流程需要强制执行 |

---

## 5. 实施落点

| 阶段 | 内容 |
| :--- | :--- |
| Phase 1 | `packages/agent-governance/spec/*` schema + 校验器 + 契约测试 |
| Phase 2 | 最小 Workflow Engine + Task State + Gate |
| Phase 3 | Trace / Span / Audit / Eval 规范与 schema |
| Phase 4 | Agent Product Registry：产品、Workflow、Skill、Prompt、Policy、版本 |
| Phase 5 | FlowLens 三个试点：`preflight_audit` / `semantic_group` / `create_workflow` |
| Phase 6 | Prompt/Skill 文件格式 + registry 迁移 + 失败闭合路由 + Task UI |
| Phase 7 | Tool/Capability 边界交给 Core/Tooling；跨运行时 parity + Visuna 第二验证 |

详细资产模型见 `docs/AGENT_PRODUCT_MODEL.md`。

---

## 6. 非目标

- 不做完整 BPMN / Temporal；
- 不做任意代码 DSL；
- 不追求完全自主多 Agent；
- 不在 Governance 层实现 Tool Manifest / 执行器 / MCP 适配器；
- 不把产品业务内容放进 Core；
- 不在只有一个产品需要时过早抽象；
- 不为了通用性牺牲固定流程的可靠性。

---

## 7. 验收标准

1. Workflow / Skill / Tool / Prompt / Task / Artifact / Action schema 可校验；
2. Pack 加载时能发现引用缺失、版本不兼容、能力不足；
3. 三个试点 Workflow 可由引擎执行，并保持现有行为；
4. 非法 task/profile/model/patch 全部显式失败；
5. Task State 可持久化、恢复、审计、标记 stale；
6. Pi / OpenCode / Python 能力矩阵可校验；
7. `npm run lint`、`npm test`、`npm run build` 通过；
8. 文档与 registry 数量、能力矩阵、版本保持一致。
