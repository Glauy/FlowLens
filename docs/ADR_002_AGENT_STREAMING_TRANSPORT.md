# ADR 002：Agent 流式传输与事件桥分层

- **日期**：2026-12-11
- **状态**：已实施
- **关联**：`docs/AGENT_OPENCODE_HARDENING_PLAN.md`、`docs/AGENT_RUNTIME_ARCHITECTURE_AND_SWITCH.md`

---

## 1. 背景

FlowLens 的 Agent 运行时同时支持 Pi Embedded、OpenCode Serve 和 Python Proxy。  
OpenCode v2.2.6 提供 `GET /api/event` SSE，可输出：

- `session.text.delta` / `session.text.ended`
- `session.tool.called` / `session.tool.success` / `session.tool.failed`
- `session.usage.updated`
- `session.execution.succeeded` / `.failed` / `.interrupted`

如果直接把这些事件写进 `OpenCodeAgentAdapter`，会带来三个问题：

1. **供应商绑定**：其他 Agent 产品（OpenAI/Anthropic/自研运行时）无法复用；
2. **协议泄漏**：FlowLens 前端事件、Trace 字段会散落在 SSE 解析代码里；
3. **可靠性不可控**：SSE 断连/旧版本服务端不可用时没有明确回退边界。

因此把流式能力拆成“通用传输层 + 供应商适配层 + 产品映射层”。

---

## 2. 决策

### 2.1 分层

```text
server/agent/streaming/
  sseParser.ts            // 纯 SSE 解析：chunk/CRLF/注释/多行 data/BOM
  asyncEventQueue.ts      // 单消费者异步队列：stream → AsyncIterable
  keyedSerialQueue.ts     // 按 key 串行、不同 key 并行（per-scope 队列）
  asyncUtils.ts           // abort / timeout / delay / 等待器
  agentStreamEvents.ts    // 供应商无关事件联合（纯类型，无供应商逻辑）
  openCodeEventNormalizer.ts // OpenCode v2 → 中性事件
  streamingTextGate.ts    // 产品显示策略：纯文本流式；JSON 信封先缓冲
  openCodeEventStream.ts  // OpenCode 专用：连接 /api/event + filter
```

- **通用层**：`sseParser`、`asyncEventQueue`、`asyncUtils`、`agentStreamEvents` 不依赖 FlowLens、OpenCode 或任何 UI 协议。
- **供应商层**：`openCodeEventStream` 只负责 OpenCode v2 事件映射；未来可新增 `openAiEventStream` / `anthropicEventStream`。
- **产品层**：`OpenCodeAgentAdapter` 把中性事件映射为 FlowLens `BackendStreamEvent`、Trace Span、提案与文本。

### 2.2 事件模型

供应商无关事件：

```ts
type AgentStreamEvent =
  | { type: 'text_delta'; sessionId; messageId?; ordinal?; delta }
  | { type: 'text_done'; sessionId; messageId?; ordinal?; text }
  | { type: 'tool_call'; sessionId; toolCallId; toolName; input? }
  | { type: 'tool_result'; sessionId; toolCallId; toolName; ok; content?; error? }
  | { type: 'usage'; sessionId; cost?; tokens? }
  | { type: 'completed'; sessionId }
  | { type: 'failed'; sessionId; error? }
  | { type: 'interrupted'; sessionId };
```

新供应商只需：

1. 实现一个 `XxxEventStream`，输出上述事件；
2. 在对应 Adapter 中映射成 FlowLens 事件与 Trace；
3. 复用同一 `StreamingTextGate` 与回退策略。

### 2.3 产品显示策略

`StreamingTextGate` 解决模型输出 JSON 信封时的体验问题：

- 纯文本 / Markdown：首块判定后立即逐 token 流式；
- `{...}` / ```json：先缓冲，最终解析出 `final_answer.answer` 后一次性输出，避免 UI 展示原始 JSON；
- 若缓冲后不是结构化 JSON，再整体输出缓冲文本。

### 2.4 可靠性

- SSE 连接失败（404/网络/旧版本）→ **自动回退**现有 `/wait` + `/message` 轮询；
- SSE 中途结束/超时 → 回退轮询，并只补发缺失文本；
- 用户中止 → `/api/session/:id/interrupt`，Trace 记中止；
- `OPENCODE_STREAMING=0` 可显式关闭 SSE，完全走旧路径；
- 不改变 Pi 的默认运行时行为。

---

## 3. 结果

- OpenCode 自由问答支持 token 级 `delta_text`；
- 结构化 JSON 不再把原始 token 流展示给用户；
- tool / usage 事件进入 Trace（`opencode.tool_call`、`opencode.tool_result`、`opencode.usage`、`opencode.stream`）；
- 通用流式组件可被其他 Agent 产品复用，不依赖 FlowLens。

## 4. 验证

- `tests/agent_streaming.test.ts`：SSE 分块/CRLF/BOM/多行 data、队列、事件归一化、gate、真实 HTTP SSE 流；
- `tests/flow_closure.test.ts`：适配器 SSE 端到端、回退轮询、同 scope 串行；
- 真实 OpenCode v2.2.6：`session.text.delta` 产生多段 `delta_text`，JSON 回复最终只输出解析后的 answer；
- `npm run lint` / `npm test` / `npm run build` 通过。
