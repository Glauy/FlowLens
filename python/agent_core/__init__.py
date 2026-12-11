"""Agent Core Python contract scaffold.

This package mirrors the TypeScript contracts in ``packages/agent-core``.
It is intentionally implementation-light: the goal is a stable wire contract
for a future asyncio/httpx runtime.
"""

from .contracts.events import AgentStreamEvent
from .contracts.pi import PiRunResult, PiStep, PiRuntimeProfile
from .contracts.runtime import (
    AgentPrompt,
    AgentRuntime,
    AgentSession,
    CreateSessionInput,
    ModelRef,
    RuntimeCapabilities,
)
from .contracts.tools import AgentTool, ToolContext, ToolDescriptor
from .contracts.product import ProductPack
from .runtimes.pi import PiRuntime

__all__ = [
    "AgentPrompt",
    "AgentRuntime",
    "AgentSession",
    "AgentStreamEvent",
    "AgentTool",
    "CreateSessionInput",
    "ModelRef",
    "PiRunResult",
    "PiRuntime",
    "PiRuntimeProfile",
    "PiStep",
    "ProductPack",
    "RuntimeCapabilities",
    "ToolContext",
    "ToolDescriptor",
]
