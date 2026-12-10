# FlowLens Python 后端 & 可切换 Agent 架构设计文档

> **文档状态：远期 Python FastAPI 迁移蓝图（未落地 `python_backend/` 目录）**
>
> 当前运行期服务端由 `server.ts`（Node 过渡网关）严格按照同契约提供 `/api/v1/system/*`、`/api/v1/storage/*`、`/api/v1/assistant/*` 与 `/api/v1/comfyui/*` 接口；如需接入外部 FastAPI 服务，可通过设置 `AGENT_RUNTIME=python-proxy` 与 `PYTHON_BACKEND_URL` 平滑转发。
>
> **核心边界原则（Strict Architecture Boundary）**
>
> **Web (React SPA) ⇄ Backend Gateway (FastAPI / Node Transition) ⇄ Agent Runtime (Pi Embedded / OpenCode / 可插拔引擎)**
>
> * **Web 严禁直接与任何 Agent / OpenCode / LLM 通信**，浏览器端不持有任何模型密钥、不感知 OpenCode 会话协议、也不执行提示词拼接。
> * **Agent 严禁直接读写宿主机真实业务文件或直接计算画布像素坐标 (`x/y`)**，画布坐标与零重叠排布完全由 Web 端确定性布局引擎 (`useWorkflowOrganizer` + `CompoundLayout`) 负责。

---

## 一、参考轻量级 Agent 产品：集成 Agent 究竟增强什么能力？

参考成熟产品（如 **n8n / Dify Workflow Copilot**、**Cursor Inline Edit**、**Notion AI**、**Figma / Miro Diagramming Assistant**），轻量级 Agent 的定位不是“嵌一个通用的闲聊机器人”，而是围绕核心场景提供 **4 项高确定性、可预览、可撤销的增强能力**：

| 能力维度 | 传统规则引擎的局限 | 轻量级 Agent 增强后提供什么 | 前端如何消费（安全落地） |
| :--- | :--- | :--- | :--- |
| **1. 业务语义级自动分组** | 纯规则只能按 `loaders / sampling / output` 等通用阶段粗分，遇到多采样器、局部重绘、脸部精修、多 ControlNet 并行支路时无法区分业务意图。 | 识别工作流真正的**功能子链路**（如“底模与 LoRA 加载”、“人物遮罩预处理”、“Qwen 指令编码”、“高清修复 Pass2”），产出带解释的合理分组方案。 | 返回 `ASSIGN_GROUPS` 提案，Web 校验节点 ID 后交给 `CompoundLayout` 自动防重叠排版，支持 `Ctrl+Z` 撤销。 |
| **2. 工作流解读与知识自动沉淀** | 用户打开陌生 JSON 仍需逐个节点点开看参数，备忘录全靠手写。 | 读懂整张图的输入条件、核心模型依赖、采样策略与可调参数，自动生成结构化 Markdown 说明与分类标签。 | 返回 `DRAFT_NOTE` / `SUGGEST_TAGS` 提案，用户一键写入「资料与备忘」和标签体系。 |
| **3. 拓扑排障与断路/冗余诊断** | 仅靠肉眼在 50+ 节点里排查为什么不出图、哪里存在多余节点或类型不匹配。 | 自动巡检孤立分支、将被 ComfyUI 剪枝跳过的节点、缺失关键输入或采样器参数异常，并定位到具体节点。 | 返回 `FOCUS_NODES` + 诊断文案，点击诊断项直接高亮画布节点并平移居中。 |
| **4. 意图驱动的局部辅助** | 无法响应用户的自然语言查询（如“这个工作流怎么换脸参考图？”、“帮我找出控制步数的节点”）。 | 基于只读图快照回答问题并附带**可点击跳转的节点锚点**。 | 返回解释文本 + `FOCUS_NODES` 引用，严禁直接修改用户原始 `rawJson`。 |

---

## 二、全局交互形式与数据流闭环

### 1. 三层职责严格划分

1. **Web 端（表现层 + 确定性图计算引擎）**
   * `src/lib/backend/contextSerializer.ts`：在发起请求前把 100KB+ 的原始 ComfyUI JSON 压缩为 **2~5KB 只读拓扑快照 (`WorkflowGraphSnapshot`)**（剔除 `pos`、`size`、`flags`、`extra` 和过长 base64）。
   * `src/lib/backend/workflowApiClient.ts`：只调用 Python 后端 REST + SSE 接口（`VITE_PYTHON_API_BASE`）。
   * `src/lib/backend/proposalValidator.ts` + `useWorkflowOrganizer`：对 Python 返回的动作提案做防御性清洗（过滤幻觉节点 ID、保证节点归属排他性），用户确认后执行排版并压入 Undo 历史栈。
2. **Python 后端（网关 + 编排器 + 安全沙盒 + Agent 路由层）**
   * **唯一对外服务入口**：负责鉴权、限流、上下文裁剪校验、Agent 路由切换、OpenCode 会话与沙盒管控、SSE 流式转发、Pydantic 结构化输出校验。
3. **Agent Runtime（可切换推理与规划后端）**
   * 默认接入 **OpenCode**（通过受限沙盒/MCP Server 运行），同时通过统一适配器接口支持切换至直连 OpenAI 兼容模型、本地 Ollama 或内置规则兜底引擎。

### 2. 标准交互时序（Preview → Apply → Undo）

1. **发现可用 Agent 配置**：Web 启动辅助面板时请求 `GET /api/v1/assistant/profiles`，获取后端托管的可切换 Agent 列表（Web 只展示 `displayName` 与 `capabilities`，不感知底层是 OpenCode 还是其他模型）。
2. **发起任务（SSE 流式）**：Web 发送 `POST /api/v1/assistant/tasks`（携带 `requestId`、`taskType`、`profileId`、`WorkflowGraphSnapshot`）。
3. **Python 后端异步流式执行**：
   * 推送 `stage`（`analyzing_graph` → `planning` → `validating`）让前端展示确定性进度；
   * 推送 `delta_text` 展示解读或诊断说明；
   * 最终通过 Pydantic 校验后推送 `proposal`（结构化 `WorkflowProposalAction[]`）；
   * 结束发送 `done`。
4. **并发与取消安全**：若用户在执行中途切换工作流或点击取消，Web 触发 `AbortController.abort()`；Python 侧监听连接断开并立即调用当前 Agent Adapter 的 `cancel(requestId)`，中止 OpenCode 子会话，防止算力浪费与状态串台。

---

## 三、Python 后端应该具体做什么 & 提供什么？

### 1. Python 后端模块建议目录（FastAPI 示例架构）

```text
python_backend/
├── app/
│   ├── main.py                      # FastAPI 入口、CORS、全局异常处理
│   ├── config.py                    # 模型密钥、OpenCode 地址、超时与安全策略配置
│   ├── api/
│   │   └── assistant_router.py      # GET /profiles, POST /tasks (SSE), POST /tasks/{id}/cancel
│   ├── schemas/
│   │   ├── snapshot.py              # 与 Web protocol.ts 1:1 对齐的 Pydantic 模型
│   │   ├── proposal.py              # 严格约束的 Output Schema (ASSIGN_GROUPS / FOCUS_NODES / ...)
│   │   └── events.py                # 标准 SSE 事件帧模型
│   ├── agent_core/
│   │   ├── base_adapter.py          # 抽象基类 BaseAgentAdapter (run_task, cancel, health_check)
│   │   ├── registry.py              # AgentRegistry：按 profile_id 路由与热切换
│   │   ├── prompt_builder.py        # 按 task_type 构造 ComfyUI 领域约束与 Few-shot
│   │   ├── proposal_guard.py        # 后置校验：剔除不存在的 node_id、补齐遗漏节点、去重分组
│   │   └── adapters/
│   │       ├── opencode_adapter.py  # OpenCode Server / CLI 桥接器 + 沙盒策略
│   │       ├── llm_api_adapter.py   # 直连模型 Function Calling 适配器（备选切换）
│   │       └── rule_adapter.py      # 轻量规则兜底适配器
│   └── mcp_tools/
│       └── workflow_mcp_server.py   # 供 OpenCode 调用的只读图查询 & 提案提交 MCP 工具集
└── requirements.txt
```

### 2. Python 后端必须承担的 5 项核心职责

#### (1) 对外提供的 HTTP / SSE 接口契约
与 Web 端 `src/lib/backend/protocol.ts` 严格对齐：

* **`GET /api/v1/assistant/profiles`**
  * 返回后端配置好且健康检查通过的 Agent Profile 列表：
    ```json
    [
      {
        "id": "opencode-workflow",
        "displayName": "OpenCode 深度工作流整理",
        "description": "支持多轮拓扑检索与复杂分支语义分组",
        "capabilities": {
          "supportsStreaming": true,
          "supportedTasks": ["semantic_group", "explain_workflow", "diagnose_graph", "suggest_metadata"]
        },
        "isDefault": true
      },
      {
        "id": "fast-structured",
        "displayName": "轻量快速分析模式",
        "capabilities": {
          "supportsStreaming": true,
          "supportedTasks": ["semantic_group", "explain_workflow"]
        }
      }
    ]
    ```
* **`POST /api/v1/assistant/tasks`**
  * 入参：`WorkflowAssistRequest`（包含 `requestId`, `workflowId`, `taskType`, `profileId`, `snapshot`, `userIntent`）。
  * 出参：`Content-Type: text/event-stream`，每帧格式 `data: <JSON of BackendStreamEvent>\n\n`：
    * `{"event": "stage", "stage": "analyzing_graph", "message": "正在分析 46 个节点与 48 条信号连线..."}`
    * `{"event": "delta_text", "text": "..."}`
    * `{"event": "proposal", "summary": "...", "actions": [...]}`
    * `{"event": "done", "requestId": "..."}`
* **`POST /api/v1/assistant/tasks/{request_id}/cancel`**（可选显式取消端点 + 客户端断连自动触发）

#### (2) 可切换 Agent 抽象层 (`BaseAgentAdapter` + `AgentRegistry`)
Python 侧定义统一抽象接口，保证随时切换 OpenCode 或其他 Agent 时，API 路由、日志、校验逻辑完全不变：

```python
class BaseAgentAdapter(ABC):
    profile: BackendAgentProfile

    @abstractmethod
    async def run_task(
        self,
        req: WorkflowAssistRequest,
        cancel_event: asyncio.Event,
    ) -> AsyncIterator[BackendStreamEvent]:
        """Yield normalized BackendStreamEvent frames."""
        ...

    @abstractmethod
    async def cancel(self, request_id: str) -> None:
        """Abort underlying OpenCode session or HTTP request immediately."""
        ...
```

#### (3) OpenCode 接入规范与强制安全沙盒（关键！）
OpenCode 默认具备文件读写与终端执行能力，**作为 Web 产品后端的子执行器时必须做隔离**：
1. **会话上下文隔离**：每次请求在内存或 `/tmp/flowlens_sessions/{request_id}` 创建**一次性只读工作区**（只写入脱敏后的 `workflow_snapshot.json`），任务结束或取消立即清理目录。
2. **禁用宿主机危险工具**：在 OpenCode 专用 Agent 配置（如 `opencode.json` / agent profile）中**关闭 `bash`、`write`、`edit`、`patch` 等文件/命令工具**，杜绝 Prompt Injection 风险。
3. **以自定义 MCP Server 暴露专有工具**：Python 后端通过 `workflow_mcp_server.py` 只暴露**图领域工具**：
   * **只读查询工具**（按需展开大工作流细节，避免一次性爆上下文）：
     * `get_workflow_overview()`：返回节点统计、模型/采样器摘要与入口/出口列表。
     * `inspect_nodes(node_ids: list[str])`：查看指定节点的完整参数与端口类型。
     * `trace_subgraph(node_id: str, direction: "up" | "down" | "both", depth: int)`：追踪上下游子链。
   * **结构化提交工具**（代替让模型吐自由文本 JSON）：
     * `submit_group_plan(groups: list[SemanticGroupAssignment], rationale: str)`
     * `submit_diagnostic_nodes(node_ids: list[str], reason: str, summary_markdown: str)`
     * `submit_workflow_note(markdown: str, suggested_tags: list[TagItem])`
4. **事件流映射**：`OpenCodeAdapter` 消费 OpenCode Server (`opencode serve`) 的 SSE/Session 事件，把工具调用映射为 `stage`、把自然语言解读映射为 `delta_text`、把 MCP `submit_*` 工具参数捕获并经 Pydantic 验证后映射为 `proposal` 事件下发给 Web。

#### (4) 输出校验与兜底修复（`proposal_guard.py`）
无论底层切换成 OpenCode 还是较小参数量的开源模型，Python 后端在推送 `proposal` 前必须做三层保障：
1. **Schema 强校验**：用 Pydantic 验证字段类型与枚举值（如 `color` 只允许 `var(--color-primary-text)` 等语义 CSS 变量）。
2. **节点真实性校验**：对比输入 `snapshot.nodes` 的 ID 集合，剔除幻觉产生的无效 `nodeId`；同一个 `nodeId` 若出现在多个分组，只保留置信度/顺序最优先的一个。
3. **未覆盖节点提醒或自动归位**：若大型工作流中有个别节点遗漏在分组外，记录 warning 或提示 Web 交由 `CompoundLayout` 独立排布在关联区域，确保**永远不丢失节点**。

#### (5) 可观测性与成本控制
* 记录每次任务的 `request_id`、`profile_id`、`task_type`、耗时、Token 消耗、校验修正次数。
* 对同一工作流指纹（`fingerprint` + `task_type` + `profile_id`）可在 Python 侧做短期结果缓存（支持 `force_refresh` 跳过），提升重复打开常见模板时的响应速度。

---

## 四、Web 端已同步完成的基础规范调整

为严格落地上述架构边界，本次已在 Web 端整理好标准对接层（未添加多余前端弹窗或假调用）：
* `src/lib/backend/protocol.ts`：定义 Web ⇄ Python 后端的完整类型契约（`WorkflowAssistRequest`、`WorkflowGraphSnapshot`、`WorkflowProposalAction`、`BackendStreamEvent`、`BackendAgentProfile`）。
* `src/lib/backend/contextSerializer.ts`：实现 `serializeWorkflowSnapshot`，自动剥离坐标与冗余大字段，将 ComfyUI 工作流压缩为干净的只读图快照。
* `src/lib/backend/proposalValidator.ts`：实现 `sanitizeGroupAssignments` 与 `validateAndSanitizeProposal`，对后端返回的任何提案做幻觉 ID 过滤与分组排他去重。
* `src/lib/backend/workflowApiClient.ts`：封装纯 HTTP/SSE 的 `PythonBackendClient`（支持 `AbortSignal` 中断与 `VITE_PYTHON_API_BASE` 环境变量配置），零 Agent/OpenCode 耦合。
* `src/hooks/useWorkflowOrganizer.ts`：已在 `applyGroupAssignments` 入口处接入 `sanitizeGroupAssignments` 安全防线。
