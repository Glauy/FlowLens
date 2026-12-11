# Agent Core Python 迁移说明

- **日期**：2026-12-12
- **目标**：保持 Agent Core 的契约稳定，使 TypeScript 版本可逐步迁移到 Python（`asyncio` / `httpx` / Pydantic），并让 FlowLens、Visuna 等产品继续复用同一套事件与工具协议。
- **原则**：先冻结契约，再迁移实现；TS / Python 可以并行存在，通过 HTTP/SSE 或进程内边界互操作。

---

## 1. 模块映射

> 已提供可运行的 Python 契约脚手架：`python/agent_core`。  
> 已实现通用 `PiRuntime`（`python/agent_core/runtimes/pi/runtime.py`），覆盖工具循环、事件输出与最终结果。  
> 验证：`cd python && python -m pytest -q`。当前 6 个测试通过。

| TypeScript | Python 建议 | 说明 |
| :--- | :--- | :--- |
| `contracts/events.ts` | `agent_core/contracts/events.py` | Pydantic models / discriminated union |
| `contracts/runtime.ts` | `agent_core/contracts/runtime.py` | `Protocol` 或 ABC |
| `contracts/model.ts` | `agent_core/contracts/model.py` | `ModelJsonClient` |
| `contracts/pi.ts` | `agent_core/contracts/pi.py` | Pi ReAct profile/observer |
| `contracts/tools.ts` | `agent_core/contracts/tools.py` | Tool descriptor + executor |
| `contracts/session.ts` | `agent_core/contracts/session.py` | SessionStore protocol |
| `contracts/trace.ts` | `agent_core/contracts/trace.py` | TraceSink |
| `contracts/product.ts` | `agent_core/contracts/product.py` | ProductPack |
| `streaming/sseParser.ts` | `agent_core/streaming/sse.py` | `httpx` + SSE parser |
| `streaming/asyncEventQueue.ts` | `agent_core/streaming/queue.py` | `asyncio.Queue` 包装 |
| `streaming/keyedSerialQueue.ts` | `agent_core/streaming/keyed_queue.py` | `asyncio.Lock` per key |
| `streaming/streamingTextGate.ts` | `agent_core/streaming/text_gate.py` | 同样逻辑 |
| `streaming/asyncUtils.ts` | `agent_core/streaming/async_utils.py` | timeout/abort helpers |
| `runtimes/opencode/*` | `agent_core/runtimes/opencode/*` | `httpx.AsyncClient` + SSE |
| `runtimes/pi/piRuntime.ts` | `agent_core/runtimes/pi/runtime.py` | async generator |
| `orchestrator/*` | `agent_core/orchestrator/*` | registry/cache/queue |

---

## 2. 契约冻结点

迁移前不要改动以下内容：

1. `AgentStreamEvent.type` 字符串：
   - `text_delta`
   - `text_done`
   - `tool_call`
   - `tool_result`
   - `usage`
   - `completed`
   - `failed`
   - `interrupted`
2. 事件字段名与 JSON 类型（见 `spec/agent-stream-event.schema.json`）。
3. Tool 描述字段：`name` / `description` / `inputSchema`（JSON Schema）。
4. 工具执行结果结构：`{ ok: boolean, result: unknown }`。
5. `ModelJsonClient.generateJson` 的请求/响应字段。
6. Product Pack 的职责：Prompt、Tools、事件映射、领域校验；不得反向依赖 Core。

---

## 3. Python 接口草案

```python
class AgentRuntime(Protocol):
    @property
    def id(self) -> str: ...
    def capabilities(self) -> RuntimeCapabilities: ...
    async def create_session(self, input: CreateSessionInput) -> AgentSession: ...

class AgentSession(Protocol):
    @property
    def id(self) -> str: ...
    async def run(
        self, prompt: AgentPrompt, signal: CancellationToken | None = None
    ) -> AsyncIterator[AgentStreamEvent]: ...
    async def interrupt(self) -> None: ...
    async def close(self) -> None: ...

class ModelJsonClient(Protocol):
    async def generate_json(self, request: ModelJsonRequest) -> ModelJsonResult: ...
```

- TS 的 `AbortSignal` 对应 Python 的 `asyncio.Event` / 自定义 `CancellationToken`；
- TS 的 `AsyncIterable<AgentStreamEvent>` 对应 `AsyncIterator`；
- 事件模型使用 Pydantic `discriminator="type"`；
- SSE 解析可使用 `httpx-sse` 或项目内解析器，行为必须与 TS 测试一致。

---

## 4. 迁移顺序

1. **契约冻结**：补充 JSON Schema、契约测试；
2. **纯工具迁移**：SSE parser、队列、text gate；
3. **OpenCode Runtime**：HTTP client、事件归一化、轮询回退；
4. **Pi Runtime**：ReAct 引擎、工具执行、model client；
5. **Orchestrator**：registry、session cache、per-scope 队列；
6. **Product Pack**：先 VisunaPack（小），再 FlowLensPack（复杂）；
7. **互操作**：TS Host 可调用 Python Core；或 Python Host 调用 TS Core（过渡期）；
8. **替换**：逐产品切换，保留回滚开关。

---

## 5. 验收

- Python 版 `AgentStreamEvent` 与 TS 版 JSON Schema 完全一致；
- 同一 fake model / fake tools 在 TS / Python 产生相同事件序列；
- OpenCode / Pi 各跑同一组 Golden Eval；
- Core 不 import 任何产品代码；
- FlowLens / Visuna Pack 均能在 Python Core 上通过契约测试。

---

## 6. 相关文件

- `packages/agent-core/spec/agent-stream-event.schema.json`
- `packages/agent-core/spec/tool.schema.json`
- `docs/AGENT_CORE_PLATFORM_PLAN.md`
