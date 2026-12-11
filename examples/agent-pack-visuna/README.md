# Visuna Pack (reference)

This is a **reference product pack**, not the final Visuna integration.

## What it proves

- Agent Core can be consumed without importing FlowLens.
- The same `PiRuntime` used by FlowLens can run a Visuna tool loop.
- Product-specific tools, prompt profile and final answer mapping stay in the pack.

## Integration checklist for the real Visuna app

1. **Model client**
   - Use `createVisunaModelClient({ baseUrl, apiKey, defaultModel })` for an
     OpenAI-compatible endpoint, or implement `ModelJsonClient.generateJson`.
   - Map usage into `AgentTokenUsage` (`promptTokens` / `completionTokens` / `totalTokens`).

2. **Tools**
   - Replace the demo tools with `rd_extract_dna`, `rd_derive_shots`, `rd_trial_shoot`.
   - Keep tool names and JSON schemas stable so prompts and eval cases remain valid.

3. **Pi profile**
   - Implement `buildStepContext` with Visuna prompts and references.
   - Implement `executeTool` against the Visuna tool layer.
   - Reuse `createVisunaPiRuntime` or construct `PiRuntime` directly.

4. **OpenCode runtime (optional)**
   - Use `OpenCodeRuntime` with a Visuna-specific `opencode.json` agent and MCP server.
   - Keep the same product pack and event mapping.

5. **Host**
   - Map `AgentStreamEvent` to Visuna SSE/WebSocket events.
   - Inject storage/auth/trace through the host, never through the core.

6. **Validation**
   - Run `tests/agent_pack_visuna.test.ts` after every core contract change.
   - Add a Visuna Golden Eval case set before production migration.
