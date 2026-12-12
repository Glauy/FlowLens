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
- [ ] 条件分支（后续增量）；
- [x] `tool` / `deterministic` / `llm` / `human` / `subworkflow` 统一通过 handler 委托；
- [x] `onFailure` / `maxRetries`（fail / ask / retry；fallback 语义后续补齐）；
- [x] Gate（`before_start` / `after_completion`；`before_stage` 后续补齐）；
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
- [ ] Host 提供 SQLite / 文件实现；
- [x] 阶段更新、Artifact、Approval、Check、Error；
- [x] 基于 existingTask 的恢复（跳过已完成阶段）；
- [ ] stale 标记与版本失效检测。

验收：

- 任务中断后可恢复；
- 重新加载后状态一致；
- 审批记录完整；
- 版本溯源可查询。

---

## Phase 3：Tool Manifest + Capability Matrix

### Task 3.1 Canonical Tool Manifest

- 一份工具定义；
- JSON Schema input/output；
- `capabilities` / `readonly` / `risk` / `requiresConfirmation`；
- 超时与结果大小限制。

### Task 3.2 Adapters

- Pi native adapter；
- OpenCode MCP adapter；
- 未来 HTTP adapter。

验收：

- 同一 Manifest 生成的 Pi / MCP 工具名称、描述、schema 一致；
- Skill 的 capability 在每个运行时都能解析；
- 不再维护第二套工具目录。

### Task 3.3 Capability Matrix

- Runtime 声明能力；
- Workflow / Skill 声明需求；
- 加载时校验；
- 路由时校验。

验收：

- 缺少 `proposal.write` 的运行时不会被分配写 Workflow；
- 错误信息明确；
- 跨运行时契约测试通过。

---

## Phase 4：FlowLens 试点

### Task 4.1 `preflight_audit`

- Workflow 定义 + 现有 handler 绑定；
- Skill：`comfy-preflight-diagnostics`；
- Gate：缺少 snapshot → needs_input；
- Completion：artifact + node ID 校验。

### Task 4.2 `semantic_group`

- 区分“阶段分组”和“LLM 语义分组”；
- 固定阶段：准备 → LLM → 修复 → Proposal；
- LLM 输出 schema 校验；
- Skill 绑定到阶段，不依赖全局关键词。

### Task 4.3 `create_workflow`

- Resolver → Compiler → Proposal；
- 记录 `knowledgeVersion` / `modelId` / `recipeId`；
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
- 恢复与 stale 提示；
- 生产审计入口（按权限）。

验收：

- 刷新后任务状态不丢失；
- 失败原因可见；
- 审批记录可查；
- 不再用聊天记录推断任务完成。

---

## Phase 7：跨运行时与第二产品验证

### Task 7.1 Eval

- Workflow-level fixtures；
- Skill selection tests；
- Tool contract tests；
- Cross-runtime parity；
- Token/cost budget assertions。

### Task 7.2 Visuna

- 第二个 Pack 使用同一 Governance Kit；
- 验证无 FlowLens 依赖；
- 记录需要产品化的差异。

验收：

- FlowLens / Visuna 都能通过契约测试；
- Core 无业务 import；
- Governance Kit 无产品 import。

---

## 检查点

### Checkpoint A：Phase 1 完成

- [x] Schema 全部落盘并通过 JSON 解析
- [x] TypeScript 契约通过
- [x] 引用/能力/重复/未知 stage 错误测试通过
- [ ] 版本范围兼容校验
- [x] `npm run lint` 通过

### Checkpoint B：Phase 2-3 完成

- [x] Workflow Engine 可跑通 fake workflow（8 个引擎测试）
- [x] Task State 可持久化/恢复（InMemory；Host 持久化待接）
- [ ] Tool Manifest 单源，Pi/MCP 一致
- [ ] 能力矩阵校验通过

### Checkpoint C：Phase 4 完成

- [ ] 三个试点 Workflow 行为不变
- [ ] 失败路径显式
- [ ] Eval 覆盖关键路径

### Checkpoint D：Phase 5-7 完成

- [ ] Prompt/Skill 文件化
- [ ] 失败闭合
- [ ] Task UI / 审计
- [ ] Visuna 验证
- [ ] 全量 lint/test/build 通过

---

## 风险

| 风险 | 影响 | 对策 |
| :--- | :--- | :--- |
| Schema 过度设计 | 开发变慢 | 只覆盖真实需要的字段；先试点 |
| 新旧路径并存 | 行为不一致 | 行为不变迁移 + 对比测试 |
| Workflow Engine 变成 DSL | 维护成本高 | 只做阶段/门禁/重试/子流程 |
| Tool Manifest 迁移影响现有工具 | 运行时失败 | 先生成适配器，再切换调用 |
| 多产品过早抽象 | Core 膨胀 | 两产品规则；Governance 单独包 |
| 文档再次漂移 | 规范失效 | schema 为源，文档生成/校验 |

---

## 当前下一步

Phase 1 MVP 已完成：schema、TypeScript 契约、引用/能力校验器、6 个契约测试。

Phase 2 MVP 已完成：顺序阶段、retry、gate、completion、InMemory Task Store、resume，8 个引擎测试。

下一步：

1. 补条件分支、`before_stage` gate、fallback 语义；
2. 用 `preflight_audit` 接入真实 FlowLens handler，保持行为不变；
3. 补 Host 的 SQLite / 文件 Task Store；
4. 版本范围兼容校验与 JSON Schema 运行时校验；
5. 再迁移 Tool Manifest 与 Prompt/Skill 文件格式。
