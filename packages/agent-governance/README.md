# @agent-core/governance（规划中）

业务无关的 Agent 治理层，位于 Agent Core 与产品 Pack 之间。

目标不是做完整 BPMN 或通用工作流平台，而是为 Agent 产品提供一套可校验、可执行、可审计的资产契约：

- Workflow Definition / Engine
- Skill 格式 / Loader / Progressive Disclosure
- Prompt Registry / Contract Lock / Versioning
- Tool Manifest / JSON Schema / Runtime Adapters
- Task State / Gates / Completion
- Artifact / Action Envelope
- Eval Harness
- Capability Matrix

## 边界

```text
Host → Product Pack → Agent Governance Kit → Agent Core
```

- 不依赖 React、SQLite、Express、FlowLens 或任何具体业务；
- 不包含 ComfyUI 节点规则、FlowLens 卡片或产品 Prompt；
- 产品内容留在各自的 Pack；
- Core 保持运行时最小化，不承载 Workflow Engine。

## 当前状态

Phase 1（契约）：

- `spec/agent-pack.schema.json`
- `spec/workflow.schema.json`
- `spec/skill-frontmatter.schema.json`
- `spec/tool.schema.json`
- `spec/prompt.schema.json`
- `spec/task.schema.json`
- `spec/artifact.schema.json`
- `spec/action.schema.json`

TypeScript 契约、校验器与最小 Workflow Engine 在后续 Phase 落地。

## 相关文档

- `docs/AGENT_PRODUCT_MODEL.md`
- `docs/ADR_003_AGENT_GOVERNANCE_KIT.md`
- `docs/AGENT_GOVERNANCE_IMPLEMENTATION_PLAN.md`
