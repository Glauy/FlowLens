"""Pi-style ReAct profile contracts."""

from typing import Any, Protocol

from pydantic import BaseModel, ConfigDict


class PiStep(BaseModel):
    model_config = ConfigDict(extra="allow")

    action: str | None = None
    thought: str | None = None
    toolName: str | None = None
    toolInput: dict[str, Any] | None = None
    answer: str | None = None


class PiToolObservation(BaseModel):
    step: int
    toolName: str
    toolInput: dict[str, Any]
    result: Any = None


class PiStepContextInput(BaseModel):
    step: int
    maxSteps: int
    baseContext: dict[str, Any]
    observations: list[PiToolObservation]
    hasImages: bool
    allowToolCalls: bool
    isLastStep: bool
    sessionId: str


class PiToolExecutionResult(BaseModel):
    ok: bool
    result: Any = None


class PiRuntimeProfile(Protocol):
    responseSchema: Any
    maxSteps: int | None
    allowToolCalls: bool | None

    def build_step_context(self, input: PiStepContextInput) -> dict[str, Any]: ...

    async def execute_tool(
        self,
        toolName: str,
        toolInput: dict[str, Any],
        step: int,
        signal: Any | None = None,
    ) -> PiToolExecutionResult: ...


class PiRunResult(BaseModel):
    finalStep: PiStep | None = None
    observations: list[PiToolObservation]
    providerId: str | None = None
    model: str | None = None
