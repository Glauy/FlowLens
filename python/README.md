# Agent Core (Python)

Contract mirror and runtime scaffold for the TypeScript Agent Core.

## Run tests

```bash
cd python
python -m pytest -q
```

or from the repository root:

```bash
npm run test:python
```

## Implemented

- Pydantic `AgentStreamEvent` models
- Runtime / Session / Model / Pi / Tool / Product contracts
- Generic `PiRuntime` (`agent_core/runtimes/pi/runtime.py`)
- Event and Pi loop tests

## Not yet implemented

- OpenCode HTTP/SSE runtime
- FlowLens / Visuna Python packs
- Persistent session store
