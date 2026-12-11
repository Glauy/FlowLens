"""Vendor-neutral agent stream events (Pydantic mirror of TS contracts)."""

from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, ConfigDict, Field


class AgentTokenUsage(BaseModel):
    model_config = ConfigDict(extra="allow")

    input: float | None = None
    output: float | None = None
    reasoning: float | None = None
    promptTokens: float | None = None
    completionTokens: float | None = None
    totalTokens: float | None = None
    cache: dict[str, float] | None = None


class _BaseEvent(BaseModel):
    model_config = ConfigDict(extra="allow")

    type: str
    sessionId: str


class AgentTextDeltaEvent(_BaseEvent):
    type: Literal["text_delta"] = "text_delta"
    messageId: str | None = None
    ordinal: int | None = None
    delta: str


class AgentTextDoneEvent(_BaseEvent):
    type: Literal["text_done"] = "text_done"
    messageId: str | None = None
    ordinal: int | None = None
    text: str


class AgentToolCallEvent(_BaseEvent):
    type: Literal["tool_call"] = "tool_call"
    messageId: str | None = None
    toolCallId: str
    toolName: str
    input: Any = None


class AgentToolResultEvent(_BaseEvent):
    type: Literal["tool_result"] = "tool_result"
    messageId: str | None = None
    toolCallId: str
    toolName: str
    ok: bool
    content: Any = None
    error: Any = None


class AgentUsageEvent(_BaseEvent):
    type: Literal["usage"] = "usage"
    cost: float | None = None
    tokens: AgentTokenUsage | None = None


class AgentCompletedEvent(_BaseEvent):
    type: Literal["completed"] = "completed"
    output: Any = None


class AgentFailedEvent(_BaseEvent):
    type: Literal["failed"] = "failed"
    error: Any = None


class AgentInterruptedEvent(_BaseEvent):
    type: Literal["interrupted"] = "interrupted"


AgentStreamEvent = Annotated[
    Union[
        AgentTextDeltaEvent,
        AgentTextDoneEvent,
        AgentToolCallEvent,
        AgentToolResultEvent,
        AgentUsageEvent,
        AgentCompletedEvent,
        AgentFailedEvent,
        AgentInterruptedEvent,
    ],
    Field(discriminator="type"),
]
