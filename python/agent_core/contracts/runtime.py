"""Runtime/session protocols mirroring contracts/runtime.ts."""

from collections.abc import AsyncIterator
from typing import Any, Protocol

from pydantic import BaseModel, ConfigDict

from .events import AgentStreamEvent


class RuntimeCapabilities(BaseModel):
    streaming: bool
    tools: bool
    images: bool
    sessions: bool


class ModelRef(BaseModel):
    providerId: str
    modelId: str
    variant: str | None = None


class AgentImageAttachment(BaseModel):
    mimeType: str
    dataBase64: str
    name: str | None = None


class CreateSessionInput(BaseModel):
    model_config = ConfigDict(extra="allow")

    key: str | None = None
    workspace: str | None = None
    model: ModelRef | None = None
    metadata: dict[str, Any] | None = None


class AgentPrompt(BaseModel):
    model_config = ConfigDict(extra="allow")

    text: str
    systemInstruction: str | None = None
    images: list[AgentImageAttachment] | None = None
    metadata: dict[str, Any] | None = None


class AgentSession(Protocol):
    @property
    def id(self) -> str: ...

    def run(
        self,
        prompt: AgentPrompt,
        signal: Any | None = None,
    ) -> AsyncIterator[AgentStreamEvent]: ...

    async def interrupt(self) -> None: ...

    async def close(self) -> None: ...


class AgentRuntime(Protocol):
    @property
    def id(self) -> str: ...

    def capabilities(self) -> RuntimeCapabilities: ...

    async def create_session(self, input: CreateSessionInput) -> AgentSession: ...
