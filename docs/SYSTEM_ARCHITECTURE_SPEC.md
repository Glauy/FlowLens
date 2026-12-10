# FlowLens 系统架构规范：存储抽象、SQLite 工作区与可切换 Agent 运行时

> **核心工程目标**：当前 Node.js (`server.ts`) 作为过渡期后端，未来平滑迁移至 **Python (FastAPI)**；同时保障 **零配置默认浏览器 IndexedDB 开箱即用**，**配置工作区后无缝切换为 真实目录 + SQLite 持久化**，以及 **Pi 嵌入式 TS Agent ⇄ OpenCode ⇄ Python 后端的零前端改动热切换**。

---

## 一、全局分层架构与设计模式

```text
┌───────────────────────────────────────────────────────────────────────────┐
│ React Frontend (src/)                                                     │
│  ├─ StorageService (Facade) ──▶ IWorkspaceStorageRepository (Repository)  │
│  │    ├─ [默认未配置] IndexedDbStorageRepository (浏览器 IndexedDB)        │
│  │    └─ [已配置后端] RemoteSqliteStorageRepository (/api/v1/storage/*)    │
│  └─ pythonBackendClient (Adapter/Proxy)                                   │
│       ├─ [服务端就绪] SSE Client (/api/v1/assistant/*)                     │
│       └─ [离线兜底]   tsPythonSimulator (本地确定性演示与拓扑模拟)          │
└───────────────────────────────────┬───────────────────────────────────────┘
                                    │ HTTP JSON + SSE (语言无关标准契约)
                                    ▼
┌───────────────────────────────────────────────────────────────────────────┐
│ Backend Gateway (当前: Express server.ts | 未来: Python FastAPI)           │
│  ├─ System Capabilities: GET /api/v1/system/capabilities                  │
│  ├─ Storage Router (/api/v1/storage/*) ──▶ IWorkspaceRepository           │
│  │    └─ SqliteWorkspaceRepository (flowlens.db + 真实工作区目录)          │
│  └─ Agent Router (/api/v1/assistant/*) ──▶ AgentRuntimeRegistry (Factory) │
│       ├─ PiEmbeddedAgentAdapter  (默认: 轻量 TS 工具循环 + 多模型网关)      │
│       ├─ OpenCodeAgentAdapter    (按需: 对接 opencode serve 工作区沙盒)    │
│       └─ PythonProxyAgentAdapter (迁移期: 透传转发至 Python FastAPI)       │
└───────────────────────────────────────────────────────────────────────────┘
```

### 所采用的规范设计模式

| 层级 | 设计模式 | 职责与收益 |
| :--- | :--- | :--- |
| **前端数据层** | **Repository + Facade + Factory** | 所有 UI 组件仅依赖稳定的 `StorageService` Facade；运行时依据 `/api/v1/system/capabilities` 或 `VITE_STORAGE_DRIVER` 自动装配 `IndexedDbStorageRepository` 或 `RemoteSqliteStorageRepository`。 |
| **后端存储层** | **Repository + Dual-Persistence (Index + Filesystem)** | 关系索引（标签、关联、坐标布局、检索）存 `flowlens.db`（SQLite WAL）；实体文件（工作流 `.json`、工程备忘 `.md`、二进制素材文件）同步落在真实工作区文件夹，方便 Git 版本管理与本地工具直读。 |
| **Agent 调度层** | **Strategy + Adapter + Registry** | `IAgentRuntimeAdapter` 统一屏蔽 `pi-embedded`、`opencode` 与未来 `python` 引擎差异；`AgentRuntimeRegistry` 仅凭 `AGENT_RUNTIME` 环境变量完成切换，无需修改路由或前端代码。 |
| **Agent 工具层** | **Command / Declarative Tool Registry** | 将领域能力（图快照检查、Preflight 体检、BOM 清单提取、安全补丁提案）封装为独立 `AgentTool`，不与任何特定 LLM SDK 强绑定，后续可直接导出为 Python Tool 或 MCP Server。 |
| **模型提供层** | **Provider Adapter Registry** | `server/llm/providerRegistry.ts` 统一封装 `gemini`（默认）、`deepseek`、`glm`、`openai_compatible`，密钥严格驻留服务端环境变量。 |

---

## 二、工作区目录结构与 SQLite 标准 Schema

当配置了 `FLOWLENS_WORKSPACE_DIR`（例如 `/data/flowlens-workspace`）时，后端（无论是过渡期 Node 还是未来 Python）均严格维护如下目录布局：

```text
<FLOWLENS_WORKSPACE_DIR>/
├── flowlens.db                 # SQLite 关系索引库 (WAL 模式, 外键开启)
├── workflows/
│   └── <workflow_id>.json      # ComfyUI 原始工作流 JSON 文件（与库内记录双向同步）
├── notes/
│   └── <workflow_id>.md        # 工作流工程备忘录 Markdown 源文件
└── assets/
    └── <asset_id>.<ext>        # 原始图片 / 音频 / 视频 / 文本资产文件
```

### 标准 SQLite DDL（Node `node:sqlite` 与 Python `sqlite3` / `SQLAlchemy` 100% 通用）

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS workflows (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  fingerprint TEXT NOT NULL DEFAULT '',
  model_info TEXT NOT NULL DEFAULT 'Universal',
  node_count INTEGER NOT NULL DEFAULT 0,
  link_count INTEGER NOT NULL DEFAULT 0,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  cover_asset_id TEXT,
  preview_mode TEXT,
  source TEXT,
  raw_json_path TEXT,
  raw_json TEXT NOT NULL,
  extracted_meta_json TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#6b7280',
  icon TEXT,
  is_system INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 99
);

CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  is_auto_detected INTEGER NOT NULL DEFAULT 0,
  is_featured INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_tags_category ON tags(category_id);

CREATE TABLE IF NOT EXISTS workflow_tags (
  workflow_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  is_auto_detected INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (workflow_id, tag_id),
  FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE,
  FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_path TEXT,
  data_url TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  width INTEGER,
  height INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS workflow_assets (
  workflow_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  asset_type TEXT NOT NULL,
  caption TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  node_id TEXT,
  param_name TEXT,
  slot_index INTEGER,
  PRIMARY KEY (workflow_id, asset_id),
  FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE,
  FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_wf_assets_asset ON workflow_assets(asset_id);

CREATE TABLE IF NOT EXISTS workflow_notes (
  workflow_id TEXT PRIMARY KEY,
  markdown_path TEXT,
  markdown TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS workflow_layouts (
  workflow_id TEXT PRIMARY KEY,
  layout_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS agent_sessions (
  scope_key TEXT PRIMARY KEY,
  messages_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS workflow_versions (
  id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL,
  label TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  node_count INTEGER NOT NULL DEFAULT 0,
  link_count INTEGER NOT NULL DEFAULT 0,
  raw_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_wf_versions_wf ON workflow_versions(workflow_id, created_at DESC);
```

---

## 三、前后端标准契约（未来迁移 Python FastAPI 对齐清单）

当未来用 **Python FastAPI** 替代 `server.ts` 时，只需实现以下同名路由与数据结构，**前端 React 代码无需修改一行**：

### 1. 系统能力探测与访问口令校验
- **`GET /api/v1/system/capabilities`**
  ```json
  {
    "backendKind": "node-transition",
    "security": {
      "authRequired": false,
      "allowCustomComfyUrl": true
    },
    "storage": {
      "mode": "sqlite-workspace",
      "configured": true,
      "workspaceDir": "/abs/path/to/workspace",
      "sqlitePath": "/abs/path/to/workspace/flowlens.db"
    },
    "agent": {
      "activeRuntime": "pi-embedded",
      "availableRuntimes": ["pi-embedded", "opencode", "python-proxy"],
      "llmReady": true,
      "defaultLlmProvider": "gemini"
    }
  }
  ```
  - 当服务端未设置 `FLOWLENS_WORKSPACE_DIR` 时，`storage.mode` 返回 `"indexeddb"`，`storage.configured` 返回 `false`，前端自动保持浏览器 IndexedDB 运行，**零配置零破坏**。
- **`POST /api/v1/system/verify-token`** — 当服务端启用 `FLOWLENS_ACCESS_TOKEN` 时验证前端提交的访问口令（仅驻留前端内存，不写入浏览器磁盘）。

### 2. 存储 Repository REST 契约 (`/api/v1/storage/*`)
- `POST /api/v1/storage/initialize` — 初始化目录、建表并导入缺省分类/示例（幂等）
- `GET /api/v1/storage/workflows` · `GET /api/v1/storage/workflows/summaries` · `GET /api/v1/storage/workflows/:id` · `PUT /api/v1/storage/workflows` · `DELETE /api/v1/storage/workflows/:id`
- `POST /api/v1/storage/workflows/:id/favorite` · `PUT /api/v1/storage/workflows/:id/cover` · `PUT /api/v1/storage/workflows/:id/preview-mode`
- `GET /api/v1/storage/categories` · `PUT /api/v1/storage/categories`
- `GET /api/v1/storage/tags` · `PUT /api/v1/storage/tags` · `DELETE /api/v1/storage/tags/:id`
- `GET /api/v1/storage/workflows/:id/tags` · `PUT /api/v1/storage/workflows/:id/tags`
- `GET /api/v1/storage/assets` · `GET /api/v1/storage/assets/summaries` · `GET /api/v1/storage/assets/:id` · `PUT /api/v1/storage/assets` · `DELETE /api/v1/storage/assets/:id` · `POST /api/v1/storage/assets/batch-delete`
- `GET /api/v1/storage/assets/:id/content` — 直接读取真实磁盘素材二进制流（含 SVG/HTML 下载安全响应头）
- `GET /api/v1/storage/workflows/:id/assets` · `POST /api/v1/storage/workflow-assets/link` · `POST /api/v1/storage/workflow-assets/bind-node` · `POST /api/v1/storage/workflow-assets/unbind-node` · `DELETE /api/v1/storage/workflows/:id/assets/:assetId`
- `GET /api/v1/storage/workflow-assets/links` · `GET /api/v1/storage/assets-usages`
- `GET /api/v1/storage/workflows/:id/notes` · `PUT /api/v1/storage/workflows/:id/notes`
- `GET /api/v1/storage/workflows/:id/layouts` · `PUT /api/v1/storage/workflows/:id/layouts`
- `GET /api/v1/storage/workflows/:id/versions` · `POST /api/v1/storage/workflows/:id/versions` · `DELETE /api/v1/storage/workflows/:id/versions/:versionId`
- `GET /api/v1/storage/agent-sessions/:scopeKey` · `PUT /api/v1/storage/agent-sessions/:scopeKey`
- `GET /api/v1/storage/backup` · `POST /api/v1/storage/backup`

### 3. Agent 运行时标准契约 (`/api/v1/assistant/*`)
- **`GET /api/v1/assistant/profiles`** · **`GET /api/v1/assistant/registry`**
- **`POST /api/v1/assistant/tasks`** → 接收 `WorkflowAssistRequest`（含客户端选定的 `llmPreference?: { providerId, model }`），返回标准 SSE 流 `BackendStreamEvent`：
  - `stage` → `plan` → `plan_step_update` → `tool_call` → `delta_text` → `artifact` → `proposal` → `done`
- 提示词/Skill 覆盖写接口（默认仅开发环境可用，生产需 `FLOWLENS_ALLOW_REGISTRY_MUTATIONS=true`）与开发期 Trace / Eval 接口（`GET /traces`、`POST /traces/:id/replay`、`GET /evals`、`POST /evals/run`）。

### 4. 本机 ComfyUI 受控连接契约 (`/api/v1/comfyui/*`)
服务端通过抽象接口 `IComfyUiGateway`（`server/services/comfyUi/`，与 Python `ComfyUiGateway(ABC)` 1:1 对齐，参见 `docs/PYTHON_PORTING_COMFY_BRIDGE.md`）提供以下端点：
- `POST /api/v1/comfyui/status` — 探测 ComfyUI `/object_info` 与 `/system_stats`
- `GET /api/v1/comfyui/object-info/summary` — 返回已安装节点的轻量分类目录清单
- `POST /api/v1/comfyui/verify-workflow` — 核验工作流节点与模型权重在本机是否就绪
- `POST /api/v1/comfyui/upload-image` — 上传工作区绑定的 `LoadImage` 输入底图至 ComfyUI `/upload/image`
- `POST /api/v1/comfyui/queue-prompt` — 提交 API Prompt JSON 至本机 ComfyUI `/prompt`（支持关联 `clientId`）
- `POST /api/v1/comfyui/interrupt` — 中断本机 ComfyUI 当前执行任务
- `GET /api/v1/comfyui/prompt-status/:promptId` — 轮询 `/queue` 与 `/history/:promptId` 返回运行进度及输出图像清单
- `GET /api/v1/comfyui/output-image` — 受控拉取 ComfyUI `/view` 光栅图像（严格文件名校验、20MB 与 PNG/JPEG/WebP 白名单限制）
- `GET /api/v1/comfyui/events` — 服务端桥接 ComfyUI `/ws` 至标准 SSE 流（实时节点高亮、采样进度与出图事件）

---

## 四、环境变量配置矩阵（渐进式切换与安全边界）

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `FLOWLENS_WORKSPACE_DIR` | *(未配置)* | 配置本地目录绝对/相对路径即启用 **SQLite + 真实目录工作区**；未配置则默认使用前端 IndexedDB。 |
| `FLOWLENS_ACCESS_TOKEN` | *(未配置)* | 可选部署访问口令。设置后所有 `/api/v1/storage/*` 写操作、全量备份、会话历史及 `/api/v1/assistant/*`、`/api/v1/comfyui/*`、`/api/llm/*` 均需携带 `Authorization: Bearer` 或 `X-FlowLens-Token`。 |
| `FLOWLENS_ALLOW_CUSTOM_COMFY_URL` | 开发=`true` / 生产=`false` | 控制是否允许前端覆盖目标 ComfyUI 服务地址；生产部署默认锁定仅连接服务端预设的 `COMFYUI_API_URL`。 |
| `COMFYUI_API_URL` | *(未配置)* | 服务端预设本机/局域网 ComfyUI 地址（如 `http://127.0.0.1:8188`）。 |
| `AGENT_RUNTIME` | `pi-embedded` | `pi-embedded`（Node 内嵌轻量 TS Agent）/ `opencode`（连接 OpenCode Serve）/ `python-proxy`（转发 Python 后端）。 |
| `OPENCODE_SERVER_URL` | *(未配置)* | 当 `AGENT_RUNTIME=opencode` 时指向 `opencode serve` 地址（如 `http://127.0.0.1:4096`）。 |
| `PYTHON_BACKEND_URL` | *(未配置)* | 迁移 Python 阶段时指向 FastAPI 服务地址（如 `http://127.0.0.1:8000`），过渡期可按模块逐步切流。 |
| `FLOWLENS_ALLOW_REGISTRY_MUTATIONS` | `false` | 生产环境是否允许修改服务端 Prompt/Skill 覆盖文件（开发环境默认允许）。 |
| `VITE_STORAGE_DRIVER` | `auto` | `auto`（根据服务端能力自动切换）/ `indexeddb` / `remote`。 |
