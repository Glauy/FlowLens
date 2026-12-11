"""Tool descriptor and execution contracts."""

from typing import Any, Protocol

from pydantic import BaseModel, ConfigDict


class ToolContext(BaseModel):
    model_config = ConfigDict(extra="allow")

    sessionId: str | None = None
    metadata: dict[str, Any] | None = None


class ToolDescriptor(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    description: str
    inputSchema: dict[str, Any] | None = None


class AgentTool(Protocol):
    @property
    def descriptor(self) -> ToolDescriptor: ...

    async def execute(self, input: Any, context: ToolContext) -> Any: ...
