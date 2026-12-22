# Agent Governance Kit 实施计划

- **状态**：实施中
- **日期**：2026-12-13
- **目标**：把 `docs/AGENT_PRODUCT_MODEL.md` 的资产模型落成可执行的通用治理层，并用 FlowLens 三个固定流程验证。
- **原则**：先契约、后引擎；先试点、后迁移；先行为不变、后重构。

---

## Phase 1：契约与校验

### Task 1.1 Schema 落盘

- [x] Workflow schema
- [x] Skill frontmatter schema
- [x] Tool manifest schema
- [x] Prompt schema
- [x] Task state schema
- [x] Artifact / Action envelope schema
- [x] Pack manifest schema

验收：

- 所有 schema 是合法 JSON；
- `$id` 唯一；
- 关键字段有 `required` 与 `additionalProperties` 约束；
- 文档示例能通过 schema 校验。

### Task 1.2 TypeScript 契约

- [x] 新增 `packages/agent-governance/src/contracts/*`；
- [x] 与 JSON Schema 字段一一对应；
- [x] 只放类型与常量，不放业务逻辑。

验收：

- `tsc --noEmit` 通过；
- 不依赖 React / SQLite / Express / FlowLens。

### Task 1.3 校验器

- [x] MVP：Pack manifest 引用完整性校验；
- [x] Workflow → Skill/Tool/Prompt 引用校验；
- [x] Skill/Workflow → Capability 校验；
- [x] 重复资源、未知 completion stage、缺失 stage tool/prompt 校验；
- [ ] JSON Schema 运行时校验（后续接入 Ajv/编译器）；
- [ ] 版本范围兼容校验（后续按 semver 实现）。

验收：

- [x] 缺少引用时失败；
- [ ] 版本不兼容时失败（待实现）；
- [x] 能力不足时失败；
- [x] 单元测试覆盖引用/能力/重复/未知 stage 错误。

---

## Phase 2：Workflow Engine + Task State

### Task 2.1 最小 Workflow Engine

支持：

- [x] 顺序阶段；
- [x] 声明式条件分支（stage `when` + 依赖允许 `skipped`）；
- [x] `tool` / `deterministic` / `llm` / `human` / `subworkflow` 统一通过 handler 委托；
- [x] `onFailure` / `maxRetries`（fail / ask / retry / fallback handler 或静态结果）；
- [x] Gate（`before_start` / `before_stage` / `after_completion`；支持 `stageId` 定向）；
- [x] Artifact / Proposal 输出；
- [x] Completion 校验。

不支持：

- 任意脚本；
- 完整 BPMN；
- 动态生成阶段。

验收：

- 用 fake handler 跑通顺序、分支、重试、gate；
- 失败时进入明确状态，不静默完成。

### Task 2.2 Task State

- [x] `AgentTask` 存储接口；
- [x] InMemory AgentTaskStore（测试/开发）；
- [x] Host 提供工作区文件实现（`.flowlens/agent_tasks.json`）；SQLite 版本后续；
- [x] 运行任务状态 GET API（`/assistant/tasks`、`/assistant/tasks/:taskId`）；
- [x] 治理中心「Agent 任务」状态页（阶段 / 输出 / 错误 / 版本）；
- [x] 阶段更新、Artifact、Approval、Check、Error；
- [x] Proposal 应用 / 撤销 / 错误结果回写（`proposalResults`）与任务状态推导（`awaiting_approval` ↔ `applied`）；
- [x] Governance Engine run summary（`checks` / stage `attempts` / `versions` / `verified` 状态）回写宿主 AgentTask；
- [x] 基于 existingTask 的恢复（跳过已完成阶段）；
- [ ] stale 标记与版本失效检测。

验收：

- 任务中断后可恢复；
- 重新加载后状态一致；
- 审批记录完整；
- 版本溯源可查询。

---

## Phase 3：Observability / Trace / Audit / Eval

> Tool Manifest、执行器与 MCP 适配器属于 Core / Tooling，不进入 Governance。
> Governance 只负责 capability 声明、校验与观测规范。

### Task 3.1 Trace / Span 规范

- [x] `traceId` / `productId` / `taskId` / `workflowId` / `stageId` / `sessionId` schema；
- [x] Span kind：`request` / `router` / `workflow` / `stage` / `skill` / `prompt` / `tool` / `llm` / `proposal` / `artifact` / `approval` / `error`；
- [x] 状态、开始/结束时间、耗时；
- [x] 输入/输出摘要、attributes、token usage、cost、error；
- [x] 通用脱敏、截断、确定性采样、时间/数量保留策略（`sanitizePayload` + `InMemoryTraceStore`）；
- [x] 宿主 Trace 记录投影接入通用 `AgentTraceStore`（`sanitizeTraceRecord` + 确定性采样 + 保留）；
- [x] 支持从 Task 反查 Trace、从 Trace 反查 Task 的字段（`taskId` / `traceId`）；
- [x] 试点：`preflight_audit` 阶段级 Trace Span（scan / rules / report）；
- [x] 扩展到 `guided_tour` / `extract_controls` / `compare_workflows` / `create_workflow` / `modify_workflow` / `semantic_group` / `inspect_selection` / `audit_library` / `match_workflow` / `link_asset` / `library_query` 与 compound 工作流。

验收：

- 一次任务可以完整还原阶段、工具、LLM、提案、审批链路；
- 敏感字段有明确 redaction 规则；
- Trace 失败不会影响主任务。

### Task 3.2 Audit 规范

- [x] Audit schema / contract；
- [x] 通用 Append-only `InMemoryAuditStore`（重复 id 拒绝、脱敏/截断、保留与过滤查询）；
- [x] 宿主写操作、审批、配置变更、Prompt/Skill 变更接入 AuditStore（JSONL 落盘 + `/assistant/audit` 查询）；
- [x] `actor` / `action` / `resource` / `decision` / `timestamp` 字段；
- [x] 关联 `taskId` / `traceId`；
- [x] 覆盖写操作、审批、配置变更、Prompt/Skill 变更；
- [x] 与开发调试 Trace 分离（独立 schema）。

验收：

- 谁在什么时候批准/拒绝了什么，可追溯；
- 写操作有审计记录；
- 生产环境不依赖开发 Trace 作为审计来源。

### Task 3.3 Eval 规范

- [x] Eval Case / Eval Run schema 与 contract；
- [x] 通用 Eval harness（`runEvalHarness` / `evaluateEvalAssertions`）；
- [x] 核心固定 Workflow 与关键 Skill 绑定 Eval Case（guided_tour / preflight_audit / extract_controls / semantic_group / create_workflow，含缺模型 / 缺任务失败用例）；
- [x] fixture、期望 Artifact / Proposal / Check / Tool / Skill / token / cost 断言；
- [x] 基线对比、token/cost 预算、跨运行时对比（`compareEvalRuns` + Eval harness）；
- [x] Eval 结果关联 Trace 的字段（`traceId`）。

验收：

- 固定流程有成功、失败、缺上下文三类用例；
- 修改 Prompt/Skill 后可回归；
- 跨 Pi / OpenCode 可比较。

### Task 3.4 Capability Matrix（治理侧）

- [x] Runtime 声明能力（context 注入）；
- [x] Workflow / Skill 声明需求；
- [x] Pack 加载时校验；
- [ ] 路由时校验；
- [x] Governance 不包含 Tool Manifest / MCP 适配器。

验收：

- 缺少 `proposal.write` 的运行时不会被分配写 Workflow；
- 错误信息明确；
- 跨运行时契约测试通过；
- Governance 不包含 Tool Manifest / MCP 适配器代码。

---

## Phase 4：Agent Product Registry + FlowLens 试点

### Task 4.0 Agent Product Registry

- [x] 产品 ID / 版本 / 状态（FlowLens MVP）；
- [x] Workflow / Skill / Prompt / Tool 清单；
- [x] `/assistant/registry` 返回 workflows + product；
- [x] 治理中心新增「Agent 工作流」查看页；
- [x] Trace 记录并展示 agentWorkflowId / Name / Version / skillIds / promptIds；
- [x] Trace 支持按 Agent 工作流筛选，搜索覆盖 Skill / Prompt；
- [x] Skill / Prompt 详情可反查关联 Agent 工作流；
- [x] 当前发布版本与回滚版本（发布快照 / 回滚 / 历史保留 + 治理中心「发布与观测」页）；
- [x] 观测配置：采样、脱敏、保留、告警（配置持久化 + 告警列表）；
- [x] Eval 套件与最近结果；
- [ ] 运行时能力矩阵详情。

验收：

- [x] 能查看当前产品的 Workflow、Skill、Prompt 清单与详情；
- [x] 能从 Trace 看出使用了哪个 Agent Workflow 与 Skill；
- [ ] 能按产品/版本查询 Trace、Audit、Eval；
- [x] 不包含工具实现。

### Task 4.1 `preflight_audit`

- [x] Workflow 定义（`PREFLIGHT_AUDIT_WORKFLOW`）由 Governance Workflow Engine 执行 `scan → rules → report`，并以 `preflight_audit` artifact 完成校验；
- [x] 声明式阶段（`scan → rules → report`）绑定现有 handler；
- [ ] Skill：`comfy-preflight-diagnostics`（已登记到产品 Catalog，尚未做阶段级 Skill/Prompt 注入）；
- [ ] Gate：缺少 snapshot → needs_input（后续接入 `before_start` gate）；
- Completion：`requiredStages` + `requiredArtifacts`（`preflight_audit`）已启用；node ID 校验待补。

### Task 4.2 `semantic_group`

- [x] 确定性 `semantic_group` / `compound_full_organize` 由 Governance Workflow Engine 执行（`classify → group → proposal`，`group_plan_emitted` 完成校验）；
- [x] `semantic_group_llm` 补齐 `compact → organize → repair → proposal` 阶段级 Trace / Task State（记录 provider / model / usage / 失败与取消）；
- 区分“阶段分组”和“LLM 语义分组”；
- 固定阶段：准备 → LLM → 修复 → Proposal；
- LLM 输出 schema 校验；
- Skill 绑定到阶段，不依赖全局关键词。

### Task 4.3 `create_workflow`

- [x] `create_workflow` / `compound_create_and_link` 由 Governance Workflow Engine 执行（`resolve → guard → compile → [match] → proposal`，`create_proposal_emitted` 完成校验）；
- [x] Resolver → Compiler → Proposal 阶段绑定现有知识目录逻辑；
- [x] 记录 `knowledgeVersion` / `modelId` / `recipeId`（engine versions、stage output 与 compile trace）；
- [x] 解析失败/编译失败保留结构化 error events，不生成提案；
- 可选：创建后自动 preflight。

验收：

- 三个试点行为与现有实现一致；
- 失败路径显式；
- 任务状态可查询；
- Eval 覆盖成功/失败/缺上下文。

---

## Phase 5：Prompt / Skill 迁移

### Task 5.1 Skill 文件格式

- `skills/<id>/SKILL.md`；
- frontmatter + 正文；
- references；
- 加载器与索引；
- 迁移 6 个现有 Skill。

### Task 5.2 Prompt Registry

- coreContract / policy 双层；
- 版本、diff、回滚；
- 变量 allowlist；
- 生产修改权限与审计；
- 迁移 2 个现有 Prompt。

验收：

- Skill/Prompt 可由文件加载；
- 修改有版本记录；
- 保存失败明确报错；
- 文档数量与实际一致。

---

## Phase 6：失败闭合与 UI

### Task 6.1 路由

- `taskType` / `profileId` / `model` 白名单；
- `missingContext` / `unsupported` / `needsClarification` 结构化返回；
- 结构化任务缺上下文不落 ReAct；
- 参数补丁全部失败 → 明确失败；
- 附件拒绝 → 用户可见。

### Task 6.2 Task UI

- 任务状态条；
- 阶段、Artifact、Proposal、Approval、Check；
- [x] Proposal 执行结果（已应用 / 已撤销 / 失败）与任务状态实时同步；
- [x] 工作流引擎摘要（checks / attempts / versions / verified）与阶段重试次数展示；
- 恢复与 stale 提示；
- 生产审计入口（按权限）。

验收：

- 刷新后任务状态不丢失；
- 失败原因可见；
- 审批记录可查；
- 不再用聊天记录推断任务完成。

---

## Phase 7：Tooling 边界、跨运行时与第二产品验证

### Task 7.1 Tooling 边界交接

- Tool Manifest、执行器、Pi/MCP 适配器归 Agent Core / Tooling；
- Governance 只保留 capability 声明与校验；
- 加边界测试：Governance 不 import 工具适配器、MCP Server、执行器。

验收：

- Governance 不包含 Tool Manifest / MCP adapter / executor；
- Workflow / Skill 只通过 capability 引用工具能力。

### Task 7.2 跨运行时 parity

- Pi / OpenCode 执行同一 Workflow；
- 比较阶段、Trace、Artifact、Proposal、Approval；
- Eval 使用 Phase 3 的 harness；
- Token/cost budget 断言。

### Task 7.3 Visuna

- 第二个 Pack 使用同一 Governance Kit；
- 验证无 FlowLens 依赖；
- 记录需要产品化的差异。

验收：

- FlowLens / Visuna 都能通过契约测试；
- Core 无业务 import；
- Governance Kit 无产品 import；
- Governance Kit 不包含工具实现。

---

## 检查点

### Checkpoint A：Phase 1 完成

- [x] Schema 全部落盘并通过 JSON 解析
- [x] TypeScript 契约通过
- [x] 引用/能力/重复/未知 stage 错误测试通过
- [ ] 版本范围兼容校验
- [x] `npm run lint` 通过

### Checkpoint B：Phase 2 完成

- [x] Workflow Engine 可跑通 fake workflow（8 个引擎测试）
- [x] Task State 可持久化/恢复（InMemory + Host 工作区文件）
- [x] Gate / Completion / 失败闭合
- [x] 条件分支 / before_stage gate / fallback 语义

### Checkpoint B2：Phase 3 完成

- [x] Trace / Span schema
- [x] Audit schema
- [x] Eval schema
- [x] 脱敏 / 采样 / 保留策略
- [x] 能力矩阵治理侧校验

### Checkpoint C：Phase 4 完成

- [x] Agent Product Registry MVP（workflow / skill / prompt 可查看）
- [x] 治理中心「Agent 工作流」页
- [x] Trace 展示 Agent Workflow 与 Skill
- [x] 治理中心「Agent 任务」页 + 阶段级 Task State
- [x] 阶段级 Trace Span 试点（preflight_audit）
- [x] 三个试点 Workflow 迁移到引擎后行为不变
- [x] 失败路径显式
- [x] Eval 覆盖关键路径

### Checkpoint D：Phase 5-7 完成

- [ ] Prompt/Skill 文件化
- [x] 失败闭合
- [x] Task UI / 审计
- [x] Tooling 边界交接
- [x] Visuna 验证
- [x] 全量 lint/test/build 通过

---

## 风险

| 风险 | 影响 | 对策 |
| :--- | :--- | :--- |
| Schema 过度设计 | 开发变慢 | 只覆盖真实需要的字段；先试点 |
| 新旧路径并存 | 行为不一致 | 行为不变迁移 + 对比测试 |
| Workflow Engine 变成 DSL | 维护成本高 | 只做阶段/门禁/重试/子流程 |
| Tool 边界再次混入 Governance | 治理层变成工具 SDK | 固定边界：Governance 只管 capability 引用 |
| 多产品过早抽象 | Core 膨胀 | 两产品规则；Governance 单独包 |
| 文档再次漂移 | 规范失效 | schema 为源，文档生成/校验 |

---

## 当前下一步

Phase 1 MVP 已完成：schema、TypeScript 契约、引用/能力校验器、6 个契约测试。

Phase 2 MVP 已完成：顺序阶段、retry、gate、completion、InMemory Task Store、resume，8 个引擎测试。

Phase 3 契约已完成：Trace / Span / Audit / Eval Case / Eval Run schema 与 TypeScript 契约；Tool Manifest 已移出 Governance。

下一步：

Agent Product Registry MVP、Agent 任务状态页、阶段级 Trace Span、提案结果回写任务状态，
以及 `preflight_audit`、`semantic_group`、`compound_full_organize`、`semantic_group_llm`、
`create_workflow`、`compound_create_and_link` 的 Engine / Trace / Task State 接入已完成。

下一步：

1. 完成 Phase 5 Prompt / Skill 文件化迁移与版本历史；
2. 补齐运行时能力矩阵详情与路由时 capability 校验；
3. 按需继续扩展剩余 Workflow / Skill 的 Eval Case 覆盖。
