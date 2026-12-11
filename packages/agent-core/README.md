# Agent Core

Business-agnostic agent base layer.

## Rules

- No imports from FlowLens, Visuna, ComfyUI, React or any product code.
- Public contracts are JSON-friendly and mapped 1:1 to Python/Pydantic types.
- Runtime implementations and product packs depend on `contracts/`, never the reverse.
- Product packs declare ports for host capabilities; hosts implement and inject them.
- `npm run lint:core` enforces the import boundary.

## Layout

```text
src/
  contracts/    runtime, session, events, tools, prompts, trace, product, host
  streaming/    SSE parser, async queue, keyed queue, text gate, async utils
  tools/        generic tool registry / executor
  prompts/      generic prompt / skill registry mechanisms
  modelClients/ OpenAI-compatible model client
  orchestrator/ runtime registry, session cache
  runtimes/     runtime-specific transports (OpenCode, Pi, ...)
  eval/         runtime-agnostic golden eval comparison
spec/
  agent-stream-event.schema.json
  tool.schema.json
```

## Contracts and portability

- `docs/AGENT_CORE_PLATFORM_PLAN.md`
- `docs/AGENT_CORE_PYTHON_MIGRATION.md`

## Build

```bash
npm run build:core
```

Outputs `packages/agent-core/dist` (JS + declarations). The workspace consumes
the TypeScript source through `exports` during development; switch exports to
`dist` when publishing.

## Consumers

- FlowLens: `server/agent/packs/flowlens/flowLensPack.ts`
- Visuna: `examples/agent-pack-visuna/visunaPack.ts` (reference pack)
