"""Product pack contract."""

from typing import Any, Protocol

from .events import AgentStreamEvent


class ProductPack(Protocol):
    @property
    def id(self) -> str: ...

    @property
    def prompts(self) -> list[Any]: ...

    @property
    def tools(self) -> list[Any]: ...

    def map_event(self, event: AgentStreamEvent) -> list[dict[str, Any]]: ...
