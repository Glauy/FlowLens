# FlowLens × ComfyUI Web UI Runtime Bridge — Python FastAPI 对齐迁移指南

本文档定义 **FlowLens 作为 ComfyUI 标准 Web UI** 与底层 ComfyUI 服务端通信的网关架构与协议规范，确保当前 **Node.js 过渡实现**与未来 **Python FastAPI 后端**在接口路径、数据契约、安全校验及实时事件流上保持 1:1 等价。

---

## 一、架构分层与文件映射

| 职责 | 当前 Node.js 模块 | 目标 Python 模块 |
| :--- | :--- | :--- |
| 前后端语言无关契约 | `src/lib/backend/comfyProtocol.ts` | `backend/schemas/comfy_protocol.py` (Pydantic v2) |
| 装机 BOM 提取与导出 | `src/lib/comfyBom.ts` | `backend/services/comfy_bom.py` (可选服务端复用) |
| 网关抽象接口 | `server/services/comfyUi/gatewayInterface.ts` (`IComfyUiGateway`) | `backend/services/comfyui/gateway.py` (`ComfyUiGateway(ABC)`) |
| HTTP 运行时实现 | `server/services/comfyUi/httpComfyGateway.ts` | `backend/services/comfyui/http_gateway.py` (`httpx.AsyncClient`) |
| URL / 文件名 / MIME 校验 | `server/services/comfyUi/urlValidation.ts` | `backend/services/comfyui/url_validation.py` |
| WebSocket ⇄ SSE 桥接 | `server/services/comfyUi/wsBridge.ts` | `backend/services/comfyui/ws_bridge.py` (`websockets` + `StreamingResponse`) |
| API 路由暴露 | `server/services/comfyUi/router.ts` (`/api/v1/comfyui/*`) | `backend/routers/comfyui.py` (`APIRouter(prefix="/api/v1/comfyui")`) |

---

## 二、标准 HTTP + SSE 路由对照（与 ComfyUI 原生接口映射）

| FlowLens Gateway 路由 | 对应 ComfyUI 原生端点 | 用途与安全边界 |
| :--- | :--- | :--- |
| `POST /api/v1/comfyui/status` | `GET /object_info` + `GET /system_stats` | 探测节点数、模型槽位分布、GPU/VRAM 与版本号（60s 内存缓存） |
| `GET /api/v1/comfyui/object-info/summary` | `GET /object_info` | 输出轻量化节点目录清单（裁剪至最多 4000 节点，含分类/展示名/简介） |
| `POST /api/v1/comfyui/verify-workflow` | `GET /object_info` | 校验工作流所需节点与权重模型是否已在本机 ComfyUI 就绪 |
| `POST /api/v1/comfyui/upload-image` | `POST /upload/image` | 将工作区绑定的 `LoadImage` 输入底图（PNG/JPEG/WebP ≤ 20MB）转发至 ComfyUI `input/` |
| `POST /api/v1/comfyui/queue-prompt` | `POST /prompt` | 提交 API Prompt JSON 与前端预生成 `clientId`（节点数 ≤ 800） |
| `POST /api/v1/comfyui/interrupt` | `POST /interrupt` | 中断当前 ComfyUI 正在执行的推理任务 |
| `GET /api/v1/comfyui/prompt-status/:promptId` | `GET /history/:promptId` + `GET /queue` | 兜底状态轮询与产物清单回收（过滤 `../` 等非法路径） |
| `GET /api/v1/comfyui/output-image` | `GET /view` | 安全代理下载 ComfyUI 生成图像（白名单光栅 MIME + `X-Content-Type-Options: nosniff`） |
| `GET /api/v1/comfyui/events` | `WS /ws?clientId=...` | `text/event-stream` 实时执行流，按 `clientId`/`promptId` 推送标准事件帧 |

---

## 三、实时事件帧规范 (`ComfyExecutionSseEvent`)

服务端将上游 ComfyUI `/ws` 原始 JSON 消息归一化为以下标准 SSE `data:` JSON 帧：

1. `{"event": "status", "queueRemaining": 0, "promptId": "..."}`
2. `{"event": "execution_start", "promptId": "..."}`
3. `{"event": "execution_cached", "promptId": "...", "nodes": ["1", "2"]}`
4. `{"event": "executing", "promptId": "...", "nodeId": "3"}`（当上游 `node: null` 时，额外发送 `completed` 帧）
5. `{"event": "progress", "promptId": "...", "nodeId": "3", "value": 8, "max": 20}`
6. `{"event": "executed", "promptId": "...", "nodeId": "9", "outputs": [{"filename": "...", "subfolder": "...", "type": "output"}]}`
7. `{"event": "completed", "promptId": "..."}`
8. `{"event": "error", "promptId": "...", "nodeId": "3", "nodeType": "KSampler", "message": "..."}`
9. `{"event": "heartbeat", "ts": 1733800000000}`（每 15 秒心跳保活）

> **为什么使用 WS ⇄ SSE 桥接而非浏览器直连 ComfyUI WebSocket？**
> 1. 复用现有 HTTP Header 鉴权（`X-FlowLens-Token` 仅存前端内存，不暴露在 WS URL Query）。
> 2. 服务端统一拦截非标准/危险来源地址，生产环境严格锁定 `COMFYUI_API_URL`。
> 3. 与 FastAPI `StreamingResponse(..., media_type="text/event-stream")` 天然 1:1 匹配。

---

## 四、Python FastAPI 移植骨架参考

```python
from abc import ABC, abstractmethod
from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse

class ComfyUiGateway(ABC):
    @abstractmethod
    async def probe_status(self, override_url: str | None = None) -> dict: ...

    @abstractmethod
    async def get_object_info_summary(self, override_url: str | None = None) -> tuple[int, dict]: ...

    @abstractmethod
    async def verify_workflow(self, raw_workflow: dict, override_url: str | None = None) -> dict: ...

    @abstractmethod
    async def upload_input_image(self, filename: str, data_url: str, subfolder: str = "", overwrite: bool = True, override_url: str | None = None) -> tuple[int, dict]: ...

    @abstractmethod
    async def queue_prompt(self, prompt: dict, client_id: str | None = None, override_url: str | None = None) -> tuple[int, dict]: ...

    @abstractmethod
    async def interrupt(self, override_url: str | None = None) -> tuple[int, dict]: ...

    @abstractmethod
    async def get_prompt_status(self, prompt_id: str, override_url: str | None = None) -> tuple[int, dict]: ...

    @abstractmethod
    async def fetch_output_image(self, filename: str, subfolder: str = "", view_type: str = "output", override_url: str | None = None) -> tuple[int, str, bytes]: ...
```
