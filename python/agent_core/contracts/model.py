"""Structured JSON model client contracts."""

from typing import Any, Protocol

from pydantic import BaseModel, ConfigDict

from .events import AgentTokenUsage
from .runtime import AgentImageAttachment


class ModelJsonRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    systemInstruction: str
    userPrompt: str
    images: list[AgentImageAttachment] | None = None
    model: str | None = None
    sessionId: str | None = None
    responseSchema: Any = None
    signal: Any = None


class ModelJsonResult(BaseModel):
    model_config = ConfigDict(extra="allow")

    data: Any
    providerId: str
    model: str
    rawText: str
    usage: AgentTokenUsage | None = None


class ModelJsonClient(Protocol):
    async def generate_json(self, request: ModelJsonRequest) -> ModelJsonResult: ...
