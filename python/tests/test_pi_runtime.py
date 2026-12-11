import asyncio
from typing import Any

from agent_core.contracts.events import AgentStreamEvent
from agent_core.contracts.model import ModelJsonClient, ModelJsonRequest, ModelJsonResult
from agent_core.contracts.pi import (
    PiRunResult,
    PiRuntimeProfile,
    PiStep,
    PiStepContextInput,
    PiToolExecutionResult,
)
from agent_core.contracts.runtime import AgentPrompt
from agent_core.runtimes.pi import PiRuntime


class FakeModel(ModelJsonClient):
    def __init__(self, steps: list[PiStep]) -> None:
        self.steps = steps
        self.index = 0

    async def generate_json(self, request: ModelJsonRequest) -> ModelJsonResult:
        step = self.steps[min(self.index, len(self.steps) - 1)]
        self.index += 1
        return ModelJsonResult(
            data=step,
            providerId="fake",
            model="fake-model",
            rawText=step.model_dump_json(),
            usage={"totalTokens": 12},
        )


class FakeProfile(PiRuntimeProfile):
    responseSchema: Any = {"type": "object"}
    maxSteps = 3
    allowToolCalls = True

    def __init__(self) -> None:
        self.executed: list[tuple[str, dict[str, Any]]] = []

    def build_step_context(self, input: PiStepContextInput) -> dict[str, Any]:
        return {
            "step": input.step,
            "maxSteps": input.maxSteps,
            "observations": [item.model_dump() for item in input.observations],
        }

    async def execute_tool(
        self,
        toolName: str,
        toolInput: dict[str, Any],
        step: int,
        signal: Any | None = None,
    ) -> PiToolExecutionResult:
        self.executed.append((toolName, toolInput))
        return PiToolExecutionResult(ok=True, result={"value": 42})


def test_pi_runtime_runs_tool_loop_and_completes() -> None:
    async def scenario() -> None:
        profile = FakeProfile()
        runtime = PiRuntime(
            model=FakeModel(
                [
                    PiStep(
                        action="call_tool",
                        toolName="lookup",
                        toolInput={"q": "x"},
                    ),
                    PiStep(action="final_answer", answer="Done"),
                ]
            ),
            profile=profile,
            max_steps=3,
        )
        session = await runtime.create_session()
        events: list[AgentStreamEvent] = []
        async for event in session.run(AgentPrompt(text="do it")):
            events.append(event)

        assert [event.type for event in events] == [
            "usage",
            "tool_call",
            "tool_result",
            "usage",
            "text_done",
            "completed",
        ]
        assert profile.executed == [("lookup", {"q": "x"})]
        completed = events[-1]
        output = PiRunResult.model_validate(completed.output)
        assert output.finalStep is not None
        assert output.finalStep.answer == "Done"
        assert len(output.observations) == 1

    asyncio.run(scenario())
