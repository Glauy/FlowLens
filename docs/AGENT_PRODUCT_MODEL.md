# FlowLens Agent 产品资产模型与治理规范

- **状态**：生效（v1）
- **日期**：2026-12-13
- **适用范围**：FlowLens Agent、未来复用同一模式的 Agent 产品
- **关联文档**：
  - `docs/AGENT_PROMPT_SKILL_WORKFLOW_SPEC.md`
  - `docs/AGENT_RUNTIME_ARCHITECTURE_AND_SWITCH.md`
  - `docs/AGENT_CORE_PLATFORM_PLAN.md`
  - `docs/ADR_003_AGENT_GOVERNANCE_KIT.md`

---

## 1. 目的与核心结论

本文解决三个问题：

1. 哪些东西是**通用 Agent 机制**，可以跨产品复用；
2. 哪些东西是**产品业务内容**，必须留在产品 Pack；
3. 固定流程与自由 Agent 如何分工，才能既可控又不僵硬。

核心结论：

> 参考项目 `china-workflow-agent` 真正可复用的是“把 Agent 能力拆成可管理资产”的方法，而不是短片业务本身。  
> 它提供的是**编写规范与内容组织方式**，不是**执行引擎**。  
> FlowLens 的固定流程必须由代码/引擎强制执行，不能只靠 Agent 阅读 Markdown 指令。

因此，FlowLens 采用：

```text
固定 Workflow 为主干
  + Skill 提供专业方法
  + Tool 提供确定性能力
  + Prompt 提供角色与输出契约
  + Reference 提供长知识
  + Gate / Task State 提供可控执行
  + 有界 Agent Loop 处理真正开放的问题
```

> 术语约定：本文中的 **Workflow** 默认指 **Agent Workflow（任务编排）**；用户资产里的 ComfyUI 工作流统一写作 **ComfyUI Workflow**。**Task** 指一次 AgentTask 运行实例，不是聊天消息。

### 1.1 控制面与数据面

Agent 产品治理首先要区分两层：

| 层 | 负责 | 不负责 |
| :--- | :--- | :--- |
| **控制面（Governance）** | 产品定义、Workflow / Skill / Prompt / Policy、Task State、Trace / Audit / Eval、版本与发布 | 工具实现、MCP 适配器、模型调用、HTTP/SSE、SQLite |
| **数据面（Core / Host）** | 运行时、工具执行与适配、模型客户端、流式传输、存储、鉴权 | 产品业务定义、Prompt 策略、质量门禁 |

因此：

- **Tool 的实现与适配器属于数据面**，由 Agent Core / Tooling / Host 管理；
- Governance 只声明“需要什么 capability”，例如 `graph.read`、`node.inspect`、`env.verify`；
- Governance 不定义 Tool Manifest、不生成 MCP Server、不实现执行器；
- Trace / Audit / Eval 属于控制面，是 Governance 的第一等资产。

---

## 2. 七种资产

| 资产 | 回答的问题 | 通用机制 | 产品内容 |
| :--- | :--- | :--- | :--- |
| **Agent Workflow** | 做什么、按什么顺序、哪里必须停、什么算完成 | Workflow schema、状态机、门禁、重试、完成条件 | 具体阶段、业务规则、交付物 |
| **Skill** | 某类问题怎么做得好 | `SKILL.md` 格式、加载器、渐进披露、版本、冲突处理 | 具体经验、避坑清单、质量标准 |
| **Tool / Capability** | 确定性地读/写/算什么 | Governance 只声明 capability 与依赖；Tool Manifest、执行器、MCP 适配器属于 Core / Host | 具体函数实现（数据面） |
| **Prompt** | Agent 是谁、输出什么结构、业务偏好 | Registry、契约锁定、变量插值、版本、覆盖/回滚 | 角色、策略、输出协议 |
| **Reference** | 需要时再查的长知识 | 索引、按需加载、版本、引用关系 | 模型能力表、成本表、领域资料 |
| **Template** | 交付物长什么样 | Artifact schema、渲染器注册、校验 | 报告模板、卡片结构 |
| **Task State** | 这次任务做到哪了 | 状态模型、持久化、审批记录、恢复 | 阶段、产物、阻塞项 |

### 2.1 边界规则

- Workflow 管顺序和门禁；
- Skill 管方法和经验；
- Tool 管确定性动作，但 Governance 只声明 **capability 依赖**，不管理工具实现；
- Prompt 管角色和输出契约；
- Reference 管长知识；
- Template 管产物结构；
- Task State 管执行状态。

不要让它们互相越界：

- Workflow 不要复制 Skill 的详细方法论；
- Skill 不要规定 Workflow 的阶段顺序；
- Tool 不要包含主观业务判断；
- Prompt 不要承载长领域知识；
- Reference 不要变成执行逻辑；
- Task State 不要用聊天消息代替。

---

## 3. 分层模型

```text
Product UI
  └─ Agent Surface / Artifact Renderers / Action Executors
        ↑
Product Pack（业务内容）
  ├─ workflows/
  ├─ skills/
  ├─ prompts/
  ├─ tools/
  ├─ evals/
  └─ pack.json
        ↑
Agent Governance Kit（通用机制）
  ├─ workflow schema + engine
  ├─ skill format + loader
  ├─ prompt registry + versioning
  ├─ tool manifest + JSON Schema + adapters
  ├─ task state + gates + completion
  ├─ artifact/action envelope
  ├─ eval harness
  └─ capability matrix
        ↑
Agent Core（运行时，无业务）
  ├─ contracts
  ├─ runtimes (Pi / OpenCode / Python)
  ├─ session / events / streaming
  ├─ tool/prompt/skill registry 基础机制
  └─ trace contracts
        ↑
Host（部署集成）
  ├─ HTTP / SSE
  ├─ SQLite / workspace
  ├─ auth / secrets
  └─ ComfyUI / Python bridge
```

依赖方向：

```text
Host → Pack → Governance Kit → Core
```

- Core 不知道 Pack / Host；
- Governance Kit 不知道具体业务；
- Pack 不知道 HTTP / SQLite；
- Host 负责把产品能力接入运行时和存储。

### 3.1 各层职责

| 层 | 应该负责 | 不应该负责 |
| :--- | :--- | :--- |
| Agent Core | 运行时契约、事件、会话、流式、基础 registry | 具体 Workflow、ComfyUI、SQLite、React |
| Governance Kit | Workflow/Skill/Tool/Prompt/Task 的通用 schema 与执行机制 | ComfyUI 业务规则、产品 UI |
| Product Pack | 具体 Workflow、Skill、Prompt、Tool、Eval、UI payload | HTTP、鉴权、数据库、运行时选择 |
| Host | 存储、鉴权、HTTP/SSE、工作区、密钥、外部桥接 | 具体业务判断 |
| Product UI | 卡片、画布、提案交互、任务状态展示 | Prompt 拼接、模型调用、工具执行 |

---

## 4. 通用与产品业务的判定

### 4.1 三个问题

1. **去掉产品名词，它还成立吗？**
   - 成立 → 可能是通用机制；
   - 不成立 → 留在产品 Pack。

2. **它需要强制顺序、门禁、状态吗？**
   - 需要 → Workflow；
   - 不需要，只是“怎么做更好” → Skill；
   - 只是一个确定性动作 → Tool。

3. **它需要跨产品复用吗？**
   - 需要且与业务无关 → Core / Governance Kit；
   - 需要但只在产品内复用 → Pack 内部模块；
   - 不需要 → 留在产品代码里，不要过度抽象。

### 4.2 两个产品规则

同一机制至少被两个产品需要，再上提为通用层。  
但接口和 schema 可以现在先定，避免后面返工。

FlowLens + Visuna 作为两个验证消费方：

- FlowLens 验证 ComfyUI 工程场景；
- Visuna 验证另一类产品场景；
- 两者都需要的机制，才进入 Governance Kit。

### 4.3 示例

| 内容 | 归类 | 原因 |
| :--- | :--- | :--- |
| 读取工作流节点邻域 | Tool（产品实现 + 通用契约） | 确定性动作 |
| 运行前体检的阶段顺序 | Workflow（产品内容 + 通用引擎） | 需要顺序和门禁 |
| “Flux 高 CFG 容易过曝” | Skill（产品内容） | 领域经验 |
| “不得编造 nodeId” | Prompt core contract（产品内容） | 输出红线 |
| 任务状态、审批记录 | Task State（通用机制） | 跨产品都需要 |
| ComfyUI 节点/widgetIndex | 产品业务 | 只属于 ComfyUI |
| Artifact/Action 信封 | 通用机制 | UI 可复用 |
| FlowLens 卡片渲染器 | 产品 UI | 具体展示 |

---

## 5. Workflow 规范

### 5.1 定义与实例

- **Workflow Definition**：静态定义，描述阶段、依赖、门禁、完成条件；
- **Agent Task**：一次运行实例，记录状态、产物、审批、错误。

不要用聊天消息代替 Task。

### 5.2 核心字段

| 字段 | 说明 |
| :--- | :--- |
| `id` / `version` | Workflow 标识与版本 |
| `title` / `description` | 目标说明 |
| `intentExamples` | 典型用户表达，用于路由与评测 |
| `requires` | 需要的上下文、能力、工具、Skill、Prompt |
| `stages` | 阶段列表 |
| `gates` | 门禁列表 |
| `completion` | 完成条件 |
| `output` | 预期 Artifact / Proposal / 文本 |
| `evals` | 评测用例 ID |

### 5.3 阶段类型

| 类型 | 说明 | 例子 |
| :--- | :--- | :--- |
| `tool` | 调用确定性工具 | 读取图结构 |
| `deterministic` | 执行产品代码/校验器 | 体检规则 |
| `llm` | 有界语义步骤，必须带输出 schema | 语义分组、报告解释 |
| `human` | 等待用户确认/输入 | 关键方向确认 |
| `subworkflow` | 调用另一个 Workflow | 创建后自动体检 |

### 5.4 门禁类型

| 类型 | 作用 |
| :--- | :--- |
| `context` | 缺少必要上下文时询问或阻断 |
| `user_confirm` | 用户确认后才能继续 |
| `cost` | 超过成本阈值时询问 |
| `quality` | 质量检查不通过时阻断/返工 |
| `destructive` | 删除、覆盖、不可逆操作 |
| `permission` | 运行时能力/权限不足 |

### 5.5 完成条件

Completion 不是“流结束”，而是：

- 必需阶段完成；
- 必需 Artifact 存在；
- 必需检查通过；
- 必需审批已记录；
- 可选：用户最终验收。

### 5.6 Workflow-as-Tool

固定 Workflow 同时暴露为工具：

```ts
run_workflow({
  workflowId: 'comfy.preflight_audit',
  input: { workflowId: 'wf_123' }
})
```

- 高频入口可直接调用，低延迟；
- Agent Loop 也可以调用同一个 Workflow；
- 不重复实现两套逻辑；
- 写操作仍然统一走 Proposal。

### 5.7 示例

```json
{
  "schemaVersion": "1.0",
  "id": "comfy.preflight_audit",
  "version": "1.0.0",
  "title": "运行前体检",
  "intentExamples": ["体检这个工作流", "有没有爆显存风险"],
  "requires": {
    "context": ["snapshot"],
    "capabilities": ["graph.read", "node.inspect", "env.verify"],
    "skills": ["comfy-preflight-diagnostics"],
    "tools": ["inspect_workflow_graph", "inspect_node_neighborhood"]
  },
  "stages": [
    { "id": "scan", "kind": "tool", "tool": "inspect_workflow_graph" },
    { "id": "audit", "kind": "deterministic", "handler": "preflightAudit" },
    {
      "id": "explain",
      "kind": "llm",
      "prompt": "preflight_report",
      "skills": ["comfy-preflight-diagnostics"],
      "outputSchema": "PreflightReport"
    }
  ],
  "gates": [
    { "id": "needs_snapshot", "type": "context", "when": "before_start", "effect": "ask" },
    { "id": "apply_fix", "type": "user_confirm", "when": "before_proposal_apply", "effect": "block" }
  ],
  "completion": {
    "requiredStages": ["scan", "audit", "explain"],
    "requiredArtifacts": ["preflight_audit"],
    "requiredChecks": ["all_node_ids_valid", "report_schema_valid"],
    "requiresUserAcceptance": false
  }
}
```

---

## 6. Skill 规范

### 6.1 文件格式

每个 Skill 使用 `SKILL.md`：

```md
---
id: comfy-preflight-diagnostics
version: 1
triggers: [体检, 报错, 显存, OOM, 冲突]
capabilities: [graph.read, node.inspect, env.verify]
references: [vram-matrix.md]
output: [preflight_report]
---

# 运行体检与显存避坑

## Purpose
识别显存、量化、加速 LoRA 与采样参数冲突。

## Preconditions
- 已加载工作流图快照
- 可读取节点参数

## Method
1. 检查模型家族与量化格式
2. 检查加速 LoRA 与 steps/CFG 冲突
3. 检查大图解码是否使用 Tiled VAE
4. 按严重级别排序

## Quality Criteria
- 每条结论必须引用真实 nodeId
- 不编造模型文件名
- 区分事实、推断、建议

## Output
返回 preflight_report artifact，并列出需要聚焦的节点。

## References
- `references/vram-matrix.md`
```

### 6.2 边界

- Skill 不规定 Workflow 阶段顺序；
- Skill 不保存易变事实（模型文件名、版本号、价格）；
- Skill 用 capability 声明需要什么能力，不绑定具体工具名；
- Skill 可以引用 Reference、Tool、Workflow，但不拥有它们；
- Skill 应该可被多个 Workflow 复用。

### 6.3 渐进披露

- 默认只向模型暴露 Skill 索引（ID + 一句话）；
- 命中意图或 Workflow 显式绑定时，加载完整 `SKILL.md`；
- 长知识放 `references/`，按需读取；
- 每次最多加载 N 个 Skill，避免上下文污染。

---

## 7. Capability 规范（Tool 边界）

### 7.1 职责边界

| 层 | 负责 | 不负责 |
| :--- | :--- | :--- |
| Governance | capability 名称、Workflow/Skill 的 `requires` 声明、加载/路由校验 | Tool Manifest、执行器、MCP 适配器 |
| Agent Core / Tooling | Tool Manifest、JSON Schema、执行器、原生/MCP/HTTP 适配器 | 产品 Workflow、Skill 内容、Prompt 策略 |
| Host | 权限、超时、大小限制、密钥、审计 | 业务语义判断 |

### 7.2 Capability 命名

Workflow / Skill 只声明需要什么能力，例如：

```json
{
  "requires": ["graph.read", "node.inspect", "env.verify"]
}
```

建议使用稳定、业务无关的命名：

- `graph.read`
- `node.inspect`
- `workspace.search`
- `note.read`
- `prompt.read`
- `bom.extract`
- `workflow.compare`
- `env.verify`
- `proposal.write`

具体工具名、工具 schema、MCP 前缀属于数据面，不出现在 Governance 资产里。

### 7.3 校验

- Pack 加载时校验 Workflow/Skill 的 capability 是否满足；
- 路由时校验当前 runtime 是否具备所需 capability；
- 能力不足时明确拒绝或路由到支持它的 runtime；
- 不允许“运行到一半再提示切换运行时”。

### 7.4 写操作

写操作统一走 Proposal：

```text
Tool 读取事实 → Workflow 生成 Proposal → 用户确认 → 产品执行 → 可撤销
```

不要让模型直接写工作流 JSON 或数据库。Governance 负责 Proposal 的定义、风险级别、审批与状态；具体执行器属于 Host / Tooling。

---

## 8. Prompt 规范

### 8.1 双层结构

- `coreContract`：系统锁定，不可编辑；输出协议、安全红线、提案字段；
- `defaultPolicy` / `policy`：可编辑，角色、业务偏好、回答风格。

### 8.2 Registry

- Prompt 有 ID、版本、scope、变量；
- 变量插值使用显式 allowlist；
- 修改 policy 需要版本记录、diff、回滚；
- 生产环境修改需要权限与审计；
- coreContract 只能随代码版本发布，不能由 UI 修改。

### 8.3 不要混入

- 长领域知识放 Skill / Reference；
- 固定阶段顺序放 Workflow；
- 确定性规则放 Tool；
- Prompt 只负责角色、策略与输出契约。

---

## 9. Reference、Template、Task State

### 9.1 Reference

- 长知识、模型能力表、成本表、规范文档；
- 有 ID、版本、索引；
- 按需加载；
- Skill/Workflow 通过 ID 引用，不复制内容。

FlowLens 的 ComfyUI 能力目录就是结构化 Reference。

### 9.2 Template / Artifact

通用 Artifact 信封：

```ts
interface AgentArtifactEnvelope {
  kind: string;
  schemaVersion: string;
  title?: string;
  payload: unknown;
}
```

产品注册：

- payload schema；
- 渲染器；
- 导出器（Markdown / JSON / 图片）。

### 9.3 Task State

```ts
interface AgentTask {
  id: string;
  productId: string;
  workflowId: string;
  workflowVersion: string;
  stageId?: string;
  status:
    | 'pending'
    | 'running'
    | 'awaiting_input'
    | 'awaiting_approval'
    | 'applied'
    | 'verified'
    | 'failed'
    | 'cancelled';
  input: unknown;
  artifacts: AgentArtifactEnvelope[];
  proposals: AgentActionEnvelope[];
  approvals: AgentApproval[];
  checks: AgentCheck[];
  error?: { code: string; message: string };
  versions: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}
```

Task 不是聊天记录。聊天记录是 UX，Task 是执行事实。

---

## 10. 路由与自主性

### 10.1 自主性分级

| 级别 | 形态 | 适用场景 |
| :--- | :--- | :--- |
| **L0** | 纯确定性 Workflow | 体检、对比、控制面、创建骨架、素材匹配 |
| **L1** | Workflow + 一个 LLM 步骤 | 语义分组、体检解释、提示词改写 |
| **L2** | 有界 Agent Loop | 开放式解释、跨工作流组合、未知问题排查 |
| **L3** | 多 Agent 协作 | 暂不需要，除非出现明确并行角色需求 |

绝大多数产品任务应该落在 L0/L1。

### 10.2 路由决策树

```text
用户请求
  │
  ├─ 命中固定 Workflow？
  │    ├─ 上下文完整 → 执行 Workflow
  │    └─ 上下文缺失 → 明确询问 / 报错
  │
  ├─ 未命中，但可由已有 Workflow 组合？
  │    └─ Agent Loop 调用 Workflow-as-Tool
  │
  └─ 真正开放式任务？
       └─ 有界 Agent Loop（工具 + Skill + 最大步数），否则报错
```

### 10.3 失败闭合

- 不支持的 `taskType` → 400 / error；
- 不支持的 `profileId` → 400 / error；
- 不支持的模型 → error，不回退默认；
- 结构化任务缺少上下文 → needs_input，不落自由 ReAct；
- 参数补丁全部失败 → 明确失败，不输出成功文案；
- 附件被拒绝 → 告知用户；
- 运行时能力不足 → 路由到支持它的运行时，或明确拒绝。

---

## 11. 版本与兼容

需要版本化的对象：

- Pack；
- Workflow；
- Skill；
- Capability 契约（Tool Manifest / inputSchema 的版本由 Core / Tooling 管理）；
- Prompt；
- Knowledge / Reference；
- Task。

规则：

1. Task 记录实际使用的版本；
2. Pack 加载时校验依赖版本；
3. Workflow 引用 Skill/Tool/Prompt 时校验存在性；
4. Knowledge 更新后，标记受影响 Workflow/Task 为 stale；
5. Schema 变更必须提供迁移或兼容层；
6. 不允许“静默使用旧版本”或“静默回退默认”。

---

## 12. 能力矩阵与运行时

### 12.1 能力声明

- Tool 声明 `provides`；
- Skill / Workflow 声明 `requires`；
- Runtime 声明可用能力；
- Pack 加载时校验；
- 路由时校验。

示例：

```json
{
  "pi-embedded": ["graph.read", "node.inspect", "proposal.write"],
  "opencode": ["graph.read", "node.inspect", "mcp.readonly"]
}
```

如果 Workflow 需要 `proposal.write` 而当前运行时没有：

- 路由到支持它的运行时；
- 或明确拒绝；
- 不要等模型运行到一半才说“请切换到 Pi”。

### 12.2 能力命名

建议使用稳定、业务无关的 capability：

- `graph.read`
- `node.inspect`
- `workspace.search`
- `note.read`
- `prompt.read`
- `bom.extract`
- `workflow.compare`
- `env.verify`
- `proposal.write`

产品业务名词只出现在 Pack 内。

---

## 13. FlowLens 映射

### 13.1 当前任务分类

| 当前 `taskType` | 建议归类 | 说明 |
| :--- | :--- | :--- |
| `product_command` | 入口模式 | 不是 Workflow，表示自由输入 |
| `guided_tour` | 固定 Workflow | 固定章节生成 |
| `extract_controls` | 固定 Workflow | 固定参数抽取 |
| `preflight_audit` | 固定 Workflow | 固定体检 |
| `diagnose_graph` | 固定 Workflow（与体检合并） | 当前代码复用同一处理器 |
| `compare_workflows` | 固定 Workflow | 固定 diff |
| `semantic_group` | 固定 Workflow（区分模式） | 阶段分组 vs LLM 语义分组 |
| `create_workflow` | 固定 Workflow | Resolver → Compiler → Proposal |
| `modify_workflow` | 固定 Workflow + 澄清门禁 | 未知意图先问 |
| `match_workflow` | 固定 Workflow | 召回 + 槽位匹配 |
| `link_asset` | 固定 Workflow | 绑定素材 |
| `inspect_selection` | 固定 Workflow 或 L2 | 选区解释 |
| `audit_library` | 固定 Workflow | 全库巡检 |
| `suggest_metadata` | Workflow + LLM 步骤 | 结构化建议 |
| `explain_workflow` | L2 或 guided_tour | 开放式解释 |

### 13.2 当前差距

1. 没有 Workflow schema/engine；
2. Workflow 逻辑散落在 `comfyDomainExecutor` switch；
3. Skill 是 TS 常量，不是 `SKILL.md`；
4. Tool 双目录属于 Core / Tooling 的数据面问题；Governance 先统一 capability 引用与校验；
5. Prompt/Skill registry 机制在 FlowLens Pack 内；
6. 没有 Task State / Gate / Completion；
7. 没有生产审计；
8. 共享协议里有 FlowLens 业务类型；
9. 路由返回单值，没有 missingContext / unsupported 结构；
10. 版本溯源与 stale 标记不足。

### 13.3 迁移顺序

1. 定义 schema 与校验器；
2. 用 `preflight_audit` / `semantic_group` / `create_workflow` 做试点；
3. 实现最小 Workflow Engine；
4. 统一 capability 声明与矩阵；Tool Manifest 交给 Core / Tooling；
5. 迁移 Prompt/Skill 到文件格式；
6. 增加 Task State / Gate / Audit；
7. 修复 fail-open 路由；
8. 抽取 Governance Kit，Visuna 做第二验证。

---

## 14. 非目标

- 不做完整 BPMN / Temporal；
- 不做任意代码 DSL；
- 不追求完全自主多 Agent；
- 不把所有 UI 都抽象成通用组件；
- 不把产品业务内容放进 Core；
- 不在只有一个产品需要时过早抽象；
- 不为了“通用”牺牲固定流程的可靠性。

---

## 15. 验收标准

1. Workflow / Skill / Tool / Prompt / Task / Artifact / Action 的 schema 可校验；
2. Pack 加载时能发现引用缺失、版本不兼容、能力不足；
3. 三个试点 Workflow 可由引擎执行，并保持现有行为；
4. 非法 task/profile/model/patch 全部显式失败；
5. Task State 可持久化，能恢复、审计、标记 stale；
6. Pi / OpenCode / Python 的能力矩阵可校验；
7. `npm run lint`、`npm test`、`npm run build` 通过；
8. 文档与 registry 数量、能力矩阵、版本保持一致。

---

## 16. 结论

> 参考项目适合作为“Agent 资产编写规范”，不适合作为“固定流程执行引擎”。  
> FlowLens 需要在自己的 Core 之上增加一层 Governance Kit，把 Workflow、Skill、Tool、Prompt、Task 变成可校验、可执行、可审计的资产；产品 Pack 只保留业务内容与实现。

这样，FlowLens 的固定流程可以保持稳定、可控、可测试，同时未来产品可以复用同一套模式，而不是每个产品复制一套 Agent 代码。
