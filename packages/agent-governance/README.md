# @agent-core/governance

业务无关的 Agent 产品治理层，位于 Agent Core 与产品 Pack 之间。

目标不是做完整 BPMN、工具 SDK 或通用工作流平台，而是为 Agent 产品提供一套可定义、可校验、可执行、可观测、可审计的资产契约：

- Workflow Definition / Engine
- Skill 格式 / Loader / Progressive Disclosure
- Prompt Registry / Contract Lock / Versioning
- Task State / Gates / Completion
- Artifact / Action Envelope
- Trace / Span / Audit / Eval
- Capability 声明与校验
- Agent Product Registry（后续）

## 边界

```text
Host → Product Pack → Agent Governance Kit → Agent Core
```

- 不依赖 React、SQLite、Express、FlowLens 或任何具体业务；
- 不包含 ComfyUI 节点规则、FlowLens 卡片或产品 Prompt；
- 不定义 Tool Manifest、工具执行器或 MCP/HTTP 适配器；
- Tool 实现与适配器属于 Agent Core / Tooling，Governance 只引用 capability；
- 产品内容留在各自的 Pack；
- Core 保持运行时最小化，不承载产品治理逻辑。

## 当前状态

Phase 1（契约）：

- `spec/pack.schema.json`
- `spec/workflow.schema.json`
- `spec/skill-frontmatter.schema.json`
- `spec/prompt.schema.json`
- `spec/task.schema.json`
- `spec/artifact.schema.json`
- `spec/action.schema.json`
- `spec/trace.schema.json`
- `spec/audit.schema.json`
- `spec/eval-case.schema.json`
- `spec/eval-run.schema.json`

Phase 1（TypeScript）：

- `src/contracts/*`
- `src/validation/packValidator.ts`
- Pack 引用 / capability / 重复资源校验

Phase 2（Workflow）：

- `src/workflow/workflowEngine.ts`
- 顺序阶段、retry、gate、completion、Task State、resume
- InMemory Task Store / Stage Handler Registry

## 相关文档

- `docs/AGENT_PRODUCT_MODEL.md`
- `docs/ADR_003_AGENT_GOVERNANCE_KIT.md`
- `docs/AGENT_GOVERNANCE_IMPLEMENTATION_PLAN.md`
