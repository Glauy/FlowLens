# Agent Core 通用基础层实施计划

- **日期**：2026-12-12
- **目标**：建设一套**不依赖任何具体业务**的 Agent 基础层，FlowLens、Visuna 以及后续产品都可以快速接入。
- **当前定位**：FlowLens 是第一个真实消费方；Visuna 是第二个通用性验证消费方，不作为规范来源。
- **后续迁移**：TypeScript 版本保持契约清晰、模块边界明确，便于后续迁移到 Python（`asyncio` / `httpx` / Pydantic）。

---

## 1. 目标与非目标

### 目标

1. **业务无关**：Core 不 import FlowLens、Visuna、ComfyUI、React 或任何产品代码。
2. **运行时无关**：Pi、OpenCode 以及未来运行时都实现同一套 Runtime / Session 契约。
3. **产品可插拔**：每个产品通过 Product Pack 提供工具、Prompt、Skill、事件映射和业务校验。
4. **Host 可替换**：存储、鉴权、HTTP/SSE、前端由 Host 注入，Core 不绑定数据库或 Web 框架。
5. **规范灵活**：契约稳定、扩展点明确、依赖方向单一、可做契约测试。
6. **可迁移 Python**：公共数据模型保持 JSON 友好；I/O、编排、领域逻辑分离；命名和目录可一一映射。

### 非目标

- 不做 Orca 那种开发者多 Agent 工作台；
- 不把 FlowLens 的 ComfyUI 逻辑放进 Core；
- 不把 Visuna 的业务模型放进 Core；
- 不在第一阶段实现完整多租户、计费、公网鉴权；
- 不追求“大一统 Agent 框架”，只做业务真正需要的能力。

---

## 2. 分层架构

```text
Host（产品宿主）
  FlowLens Server / Visuna Server / 未来产品
  - HTTP/SSE、鉴权、存储实现、前端
        ↑ 只依赖 Core 契约
Product Pack（业务包）
  FlowLensPack / VisunaPack / ProductXPack
  - 领域工具、Prompt、Skill、事件映射、提案/业务校验
        ↑ 实现 Core 扩展点
Agent Core（通用基础层）
  contracts / orchestrator / session / streaming / runtime
  tool registry / prompt registry / trace / policy
  - 不知道任何具体业务
```

**唯一依赖方向：Host → Pack → Core。Core 不知道 Pack/Host 的存在。**

---

## 3. 目录规划（当前实际结构）

```text
packages/agent-core/
  src/
    contracts/
      events.ts
      runtime.ts
      session.ts
      tools.ts
      prompt.ts
      trace.ts
      product.ts
      host.ts
      model.ts
      pi.ts
      index.ts
    streaming/
      sseParser.ts
      asyncEventQueue.ts
      asyncUtils.ts
      keyedSerialQueue.ts
      streamingTextGate.ts
    tools/
      toolRegistry.ts       # 通用 Tool Registry / ToolExecutor
    prompts/
      promptRegistry.ts     # 通用 Prompt Registry 机制
      skillRegistry.ts      # 通用 Keyword Skill 选择机制
    modelClients/
      openAiCompatible.ts
    runtimes/
      opencode/
        openCodeEventNormalizer.ts
        openCodeEventStream.ts
        openCodeSessionClient.ts
        openCodeRuntime.ts
      pi/
        piRuntime.ts
        promptBudgeting.ts
    orchestrator/
      runtimeRegistry.ts
      sessionCache.ts
    eval/
      evalComparison.ts    # 运行时无关的 Golden Eval 对比
    spec/
      agent-stream-event.schema.json
      tool.schema.json
    index.ts

server/agent/
  hosts/
    flowlens/
      agentRouter.ts
      runtimeRegistry.ts
      types.ts
      flowLensHost.ts
      flowLensServices.ts        # 组装 Pack 所需 Host 端口
      workspaceReadRepository.ts # WorkspaceReadPort 的 SQLite/FS 实现
      comfyUiProbe.ts            # ComfyUiProbePort 的 HTTP 实现
      pythonProxyGateway.ts
      adapters/
        openCodeAdapter.ts
        piEmbeddedAdapter.ts
        pythonProxyAdapter.ts
      observability/
        traceStore.ts
        traceNames.ts
        traceUsage.ts
        evalFixtures.ts
        evalSuite.ts
        evalStorage.ts
  packs/
    flowlens/
      flowLensPack.ts
      packServices.ts            # Pack 依赖的 Host 注入端口集合
      workspace/
        workspaceReadPort.ts     # 只读工作区契约
        comfyUiProbePort.ts      # ComfyUI 探针契约
      events/
        eventProjection.ts       # 中性事件 -> 产品流事件
        replyProjection.ts       # 最终回复解析 / 提案 / done 投影
      registry/
      tools/
      reactSchemaAndContext.ts
      paramPatchApplier.ts
      attachmentSanitizer.ts

examples/
  agent-pack-visuna/
    visunaPack.ts
    README.md

python/
  agent_core/
    contracts/
    runtimes/pi/
  tests/
```

### 命名规范

- 目录：`kebab-case` 或 `lowercase`，Python 对应 `snake_case`；
- TypeScript 接口：`AgentRuntime`、`AgentSession`、`AgentStreamEvent`；
- Python 对应：`AgentRuntime`、`AgentSession`、`AgentStreamEvent`（同一套领域名词）；
- 事件 `type` 使用稳定字符串，不使用枚举数字；
- 公共数据模型只使用 JSON 可表达的类型（字符串、数字、布尔、数组、对象），不把 `AbortSignal`、`AsyncIterable`、`Response` 放进跨层 DTO。

---

## 4. 核心契约

### 4.1 Runtime / Session

```ts
interface AgentRuntime {
  readonly id: string;
  capabilities(): RuntimeCapabilities;
  createSession(input: CreateSessionInput): Promise<AgentSession>;
}

interface AgentSession {
  readonly id: string;
  run(input: AgentPrompt, signal?: AbortSignal): AsyncIterable<AgentStreamEvent>;
  interrupt(): Promise<void>;
  close(): Promise<void>;
}
```

### 4.2 事件

```ts
type AgentStreamEvent =
  | { type: 'text_delta'; sessionId: string; delta: string; messageId?: string }
  | { type: 'text_done'; sessionId: string; text: string; messageId?: string }
  | { type: 'tool_call'; sessionId: string; toolCallId: string; toolName: string; input?: unknown }
  | { type: 'tool_result'; sessionId: string; toolCallId: string; toolName: string; ok: boolean; content?: unknown; error?: unknown }
  | { type: 'usage'; sessionId: string; cost?: number; tokens?: TokenUsage }
  | { type: 'completed'; sessionId: string; output?: unknown }
  | { type: 'failed'; sessionId: string; error?: unknown }
  | { type: 'interrupted'; sessionId: string };
```

### 4.3 Product Pack

```ts
interface ProductPack {
  readonly id: string;
  readonly prompts?: PromptProfile[];
  readonly tools?: AgentTool[];
  mapEvent?(event: AgentStreamEvent): ProductStreamEvent[];
}
```

Pack 需要宿主能力时声明自己的端口，而不是 import 宿主实现。FlowLens 当前声明：
- `WorkspaceReadPort`：工作流、备忘、文本素材只读访问；
- `ComfyUiProbePort`：本机 ComfyUI 核验。

端口实现位于 `server/agent/hosts/flowlens/`，通过 `FlowLensPackServices` 注入。

### 4.4 Host

```ts
interface AgentHost {
  readonly sessions?: SessionStore;
  readonly tools?: ToolRegistry;
  readonly trace?: TraceSink;
  now?(): number;
}
```

### 4.5 Observability / Trace

- **Core**：`TraceSpan` / `TraceSink` 只是中性契约，不存储、不推送、不判断开发环境。
- **Host**：`AgentTraceRecorder` 是 FlowLens 的真实实现，负责 span 生命周期、token 汇总、SSE 计数、开发环境内存存储、replay 与 Eval。
- **Vocabulary**：span 名称集中在 `observability/traceNames.ts`，Adapter 不再散落字符串。
- **Usage**：`observability/traceUsage.ts` 负责 Core `AgentTokenUsage` → FlowLens `TraceTokenUsage` 映射，保留 input/output/reasoning/cache。
- **Protocols**：Trace 契约在 `traceProtocol.ts`，Eval 契约拆分到 `evalProtocol.ts`，两者独立演进。
- **Bridge**：`FlowLensTraceSink` 把 Core 中性 span 转成 Host recorder 的 span，保留时间、状态、父子关系与 usage。
- **Adapter**：属于 Host，直接使用 `AgentTraceRecorder` 记录 FlowLens 阶段；Core 契约不进入 Adapter 热路径。
- **Router**：只负责创建/完成 trace 与记录 SSE 事件计数；Adapter 不感知 SSE。
- **Pack**：完全不输出 trace，也不依赖 trace 类型。

---

## 5. 实施状态

### Phase 0：计划与边界（已完成）

- [x] 本计划文档；
- [x] 创建 `packages/agent-core` 骨架；
- [x] 迁移通用 streaming / queue / event 类型；
- [x] 增加 Core 依赖边界检查（`npm run lint:core`）；
- [x] 保持 FlowLens 行为不变。

### Phase 1：Core 契约与运行时收敛（已完成）

- [x] Runtime / Session / Tool / Prompt / Trace / Product / Host 契约；
- [x] `AgentRuntimeRegistry` + `AgentSessionCache`；
- [x] `OpenCodeSessionClient` / `OpenCodeRuntime`；
- [x] `PiRuntime` + `ModelJsonClient` + `PiRuntimeProfile`；
- [x] 通用 Golden Eval 对比（`eval/evalComparison.ts`）；
- [x] FlowLens Pi / OpenCode Adapter 改用 Core Runtime。

### Phase 2：FlowLens Product Pack（已完成）

- [x] `FlowLensPack` 统一 Prompt / Skill / 快路径 / 上下文 / 提案映射；
- [x] FlowLens `registry/`、`tools/`、Pi 产品辅助迁入 `server/agent/packs/flowlens`；
- [x] Core 新增通用 Tool / Prompt / Skill Registry 机制；
- [x] FlowLens Host：Trace/Clock 注入（`server/agent/hosts/flowlens/flowLensHost.ts`）；
- [x] Trace Sink 可注入；Core 中性 span 桥接保留时间、状态、父子关系与 usage；
- [x] Core 无业务 import（边界检查通过）。
- [x] Pack 通过 `WorkspaceReadPort` / `ComfyUiProbePort` 获取宿主能力，不再 import 存储、文件系统或 HTTP 服务；
- [x] `flowLensProductPack` 以 Core `ProductPack` 形态暴露身份、Prompt 默认值与工具目录；
- [x] Pi / OpenCode Adapter 的事件投影收进 `pack/flowlens/events/`，Adapter 只负责传输与 Trace；
- [x] Pi 主流程通过 `flowLensProductPack.tools` + Core `ToolExecutor` 执行工具；
- [x] 边界检查扩展到 FlowLens Pack 与 Visuna 参考包。

### Phase 3：Visuna 验证包（已完成）

- [x] `VisunaPack` 最小实现（`examples/agent-pack-visuna`）；
- [x] 使用同一 Core `PiRuntime` 跑通任务；
- [x] 验证 Core 无 FlowLens 依赖；
- [x] 记录正式接入步骤与差异。

### Phase 4：Python 迁移准备（进行中）

- [x] 事件 JSON Schema；
- [x] Tool JSON Schema；
- [x] Core 公共模型 JSON 友好；
- [x] TS → Python 映射文档；
- [x] Python 契约脚手架（Pydantic + pytest）；
- [x] Python `PiRuntime`；
- [ ] Python OpenCode Runtime；
- [ ] 独立发布评估（当前不发布）。

---

## 6. 验收标准

### 规范

1. `packages/agent-core` 不包含业务词或业务 import；
2. Core 可独立通过 lint / 单测 / 类型检查 / 构建；
3. 任何 Runtime 必须通过同一套契约测试；
4. 新增产品只实现 Pack + Host，不需要修改 Core；
5. Pack 不 import `hosts/`、`storage/`、`services/`、`http/` 或 `node:fs`，宿主能力通过端口注入。

### 灵活

1. `AGENT_RUNTIME=pi-embedded` / `opencode` 可切换；
2. 工具可插拔（MCP / HTTP / 内置）；
3. Prompt / Skill / 事件映射由 Pack 提供；
4. 存储、鉴权、SSE 由 Host 注入。

### 回归

```bash
npm run lint
npm test
npm run build
npm run build:core
npm run test:python
```

---

## 7. 风险与对策

| 风险 | 对策 |
| :--- | :--- |
| 过度抽象 | 只抽真实复用点；FlowLens / Visuna 两方验证 |
| Core 被业务污染 | 边界检查脚本 + review 规则 |
| 迁移 Python 成本高 | 公共 DTO 保持 JSON 友好；I/O 与领域分离 |
| Runtime 行为差异 | 同一套契约测试 + Golden Eval |
| 多产品接入复杂 | 提供最小 fake pack / Visuna 参考包 |

---

## 8. 当前执行顺序

1. [x] Core 契约 + Runtime + Streaming
2. [x] FlowLens Pack / Host 边界迁移
3. [x] Visuna 参考包
4. [x] Python 契约 + PiRuntime
5. [ ] Python OpenCode Runtime
6. [ ] 真实 Pi / OpenCode Golden Eval 基线（需真实凭据）
