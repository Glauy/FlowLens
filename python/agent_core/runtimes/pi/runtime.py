"""Generic embedded Pi-style runtime (Python port).

Mirrors packages/agent-core/src/runtimes/pi/piRuntime.ts. The engine owns the
bounded ReAct loop; product packs provide context building and tool execution.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Any

from ...contracts.events import (
    AgentCompletedEvent,
    AgentStreamEvent,
    AgentTextDoneEvent,
    AgentToolCallEvent,
    AgentToolResultEvent,
    AgentUsageEvent,
)
from ...contracts.model import ModelJsonClient, ModelJsonRequest
from ...contracts.pi import (
    PiRunResult,
    PiRuntimeProfile,
    PiStep,
    PiStepContextInput,
    PiToolObservation,
)
from ...contracts.runtime import (
    AgentPrompt,
    AgentRuntime,
    AgentSession,
    CreateSessionInput,
    RuntimeCapabilities,
)


class PiAgentSession(AgentSession):
    def __init__(
        self,
        session_id: str,
        model: ModelJsonClient,
        profile: PiRuntimeProfile,
        default_model: str | None,
        max_steps: int,
        allow_tool_calls: bool,
    ) -> None:
        self._id = session_id
        self._model = model
        self._profile = profile
        self._default_model = default_model
        self._max_steps = max_steps
        self._allow_tool_calls = allow_tool_calls

    @property
    def id(self) -> str:
        return self._id

    async def run(
        self,
        prompt: AgentPrompt,
        signal: Any | None = None,
    ) -> AsyncIterator[AgentStreamEvent]:
        metadata = prompt.metadata or {}
        base_context = metadata.get("context") or {}
        session_id = str(metadata.get("sessionId") or self._id)
        model = str(metadata.get("model") or self._default_model or "")
        max_steps = int(metadata.get("maxSteps") or self._profile.maxSteps or self._max_steps)
        max_steps = max(1, min(max_steps, 8))
        allow_tool_calls = bool(
            metadata.get("allowToolCalls")
            if "allowToolCalls" in metadata
            else (
                self._profile.allowToolCalls
                if self._profile.allowToolCalls is not None
                else self._allow_tool_calls
            )
        )
        images = prompt.images or []

        observations: list[PiToolObservation] = []
        called_signatures: set[str] = set()
        final_step: PiStep | None = None
        provider_id: str | None = None
        resolved_model: str | None = None

        for step in range(1, max_steps + 1):
            is_last_step = step == max_steps
            step_context = self._profile.build_step_context(
                PiStepContextInput(
                    step=step,
                    maxSteps=max_steps,
                    baseContext=base_context,
                    observations=observations,
                    hasImages=bool(images),
                    allowToolCalls=allow_tool_calls,
                    isLastStep=is_last_step,
                    sessionId=session_id,
                )
            )

            result = await self._model.generate_json(
                ModelJsonRequest(
                    systemInstruction=prompt.systemInstruction or "",
                    userPrompt=json.dumps(step_context, ensure_ascii=False),
                    images=images if images and step == 1 else None,
                    model=model or None,
                    sessionId=session_id,
                    responseSchema=self._profile.responseSchema,
                    signal=signal,
                )
            )
            data = result.data if isinstance(result.data, PiStep) else PiStep.model_validate(result.data or {})
            provider_id = result.providerId
            resolved_model = result.model

            wants_tool = (
                allow_tool_calls
                and not is_last_step
                and data.action == "call_tool"
                and bool(data.toolName and data.toolName.strip())
            )

            if result.usage is not None:
                yield AgentUsageEvent(
                    type="usage",
                    sessionId=session_id,
                    tokens=result.usage,
                )

            if not wants_tool:
                final_step = data
                break

            tool_name = (data.toolName or "").strip()
            tool_input = data.toolInput or {}
            signature = f"{tool_name}:{json.dumps(tool_input, sort_keys=True, ensure_ascii=False)}"
            if signature in called_signatures:
                observations.append(
                    PiToolObservation(
                        step=step,
                        toolName=tool_name,
                        toolInput=tool_input,
                        result={
                            "note": "该工具及相同参数已调用过，请勿重复调用，直接根据前序结果输出 final_answer。"
                        },
                    )
                )
                continue
            called_signatures.add(signature)

            tool_call_id = f"{step}:{tool_name}"
            yield AgentToolCallEvent(
                type="tool_call",
                sessionId=session_id,
                toolCallId=tool_call_id,
                toolName=tool_name,
                input=tool_input,
            )

            try:
                execution = await self._profile.execute_tool(
                    tool_name, tool_input, step, signal
                )
                ok = execution.ok
                tool_result = execution.result
            except Exception as error:  # noqa: BLE001 - surface tool errors as observations
                ok = False
                tool_result = {"error": str(error)}

            yield AgentToolResultEvent(
                type="tool_result",
                sessionId=session_id,
                toolCallId=tool_call_id,
                toolName=tool_name,
                ok=ok,
                content=tool_result,
                error=None if ok else tool_result,
            )
            observations.append(
                PiToolObservation(
                    step=step,
                    toolName=tool_name,
                    toolInput=tool_input,
                    result=tool_result,
                )
            )

        if final_step and final_step.answer and final_step.answer.strip():
            yield AgentTextDoneEvent(
                type="text_done",
                sessionId=session_id,
                text=final_step.answer,
            )

        yield AgentCompletedEvent(
            type="completed",
            sessionId=session_id,
            output=PiRunResult(
                finalStep=final_step,
                observations=observations,
                providerId=provider_id,
                model=resolved_model,
            ).model_dump(),
        )

    async def interrupt(self) -> None:
        return None

    async def close(self) -> None:
        return None


class PiRuntime(AgentRuntime):
    def __init__(
        self,
        model: ModelJsonClient,
        profile: PiRuntimeProfile,
        default_model: str | None = None,
        max_steps: int = 4,
        allow_tool_calls: bool = True,
    ) -> None:
        self._model = model
        self._profile = profile
        self._default_model = default_model
        self._max_steps = max(1, min(max_steps, 8))
        self._allow_tool_calls = allow_tool_calls

    @property
    def id(self) -> str:
        return "pi-embedded"

    def capabilities(self) -> RuntimeCapabilities:
        return RuntimeCapabilities(
            streaming=False,
            tools=True,
            images=True,
            sessions=True,
        )

    async def create_session(self, input: CreateSessionInput | None = None) -> AgentSession:
        input = input or CreateSessionInput()
        session_id = f"pi_{id(self)}_{input.key or 'session'}"
        return PiAgentSession(
            session_id=session_id,
            model=self._model,
            profile=self._profile,
            default_model=input.model.modelId if input.model else self._default_model,
            max_steps=self._max_steps,
            allow_tool_calls=self._allow_tool_calls,
        )
