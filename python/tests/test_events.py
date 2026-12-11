from pydantic import TypeAdapter, ValidationError

from agent_core.contracts.events import AgentStreamEvent
from agent_core.contracts.pi import PiStep

adapter = TypeAdapter(AgentStreamEvent)


def test_text_delta_roundtrip() -> None:
    event = adapter.validate_python(
        {
            "type": "text_delta",
            "sessionId": "ses_1",
            "messageId": "msg_1",
            "delta": "Hello",
        }
    )
    assert event.type == "text_delta"
    assert event.delta == "Hello"
    assert event.model_dump()["sessionId"] == "ses_1"


def test_usage_and_completed_events() -> None:
    usage = adapter.validate_python(
        {
            "type": "usage",
            "sessionId": "ses_1",
            "tokens": {"input": 10, "output": 2, "totalTokens": 12},
        }
    )
    assert usage.type == "usage"
    assert usage.tokens is not None
    assert usage.tokens.totalTokens == 12

    completed = adapter.validate_python(
        {"type": "completed", "sessionId": "ses_1", "output": {"answer": "ok"}}
    )
    assert completed.type == "completed"
    assert completed.output == {"answer": "ok"}


def test_tool_and_failure_events() -> None:
    tool_call = adapter.validate_python(
        {
            "type": "tool_call",
            "sessionId": "ses_1",
            "toolCallId": "call_1",
            "toolName": "lookup",
            "input": {"q": "x"},
        }
    )
    assert tool_call.type == "tool_call"
    assert tool_call.toolName == "lookup"

    failed = adapter.validate_python(
        {"type": "failed", "sessionId": "ses_1", "error": "boom"}
    )
    assert failed.type == "failed"


def test_unknown_event_type_is_rejected() -> None:
    try:
        adapter.validate_python({"type": "unknown", "sessionId": "ses_1"})
    except ValidationError:
        return
    raise AssertionError("unknown event type should fail validation")


def test_pi_step_keeps_product_specific_fields() -> None:
    step = PiStep.model_validate(
        {
            "action": "final_answer",
            "answer": "done",
            "paramPatches": [{"nodeId": "1", "widgetIndex": 0, "newValue": 2}],
        }
    )
    assert step.answer == "done"
    assert step.model_extra is not None
    assert step.model_extra["paramPatches"][0]["widgetIndex"] == 0
