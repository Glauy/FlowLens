# FlowLens 全产品 Agent 能力全景与架构演进蓝图

> **文档定位**：本文档立足 FlowLens（面向 ComfyUI 工程师与创作者的工作流资产库、可视化读图器与素材资产池）的产品全局视角，系统审查当前 Agent 架构的根本局限，定义全产品 8 大模块的 AI/Agent 扩展矩阵与克制边界，并规划 P0 / P1 / P2 三阶段最佳实践落地路线。  
> **配套底层规范**：关于 Prompt 分层治理、Skill 渐进披露、ReAct 协议、Trace DAG 与 Python FastAPI 迁移接口，请参阅 `docs/AGENT_PROMPT_SKILL_WORKFLOW_SPEC.md`。

---

## 1. 现状深度审计：为什么旧方案“只覆盖局部且不是最佳架构”？

早期实现把绝大多数 AI 能力封装在右下角 `AgentCopilotDrawer` 的聊天框中，并通过规则脚本快速跑通了几种演示卡片。从生产级 Agent 产品标准审视，存在 **4 个结构性瓶颈**：

### 1.1 单轮失忆（缺少多轮会话上下文）
- **现状问题**：`WorkflowAssistRequest` 未携带对话历史 `conversationHistory`，每次发送消息都是无状态的单轮请求。
- **典型失效**：用户先问“这个工作流用了哪些 LoRA”，紧接着追问“把刚才提到的第二个 LoRA 权重降到 0.6，再把结果写进备忘录”，Agent 无法解析指代关系。
- **架构目标**：引入有界滑动窗口的 `conversationHistory`（含近期对话文本与已执行提案结果摘要），让 ReAct 具备真实的多轮推理与渐进修改能力。

### 1.2 规则硬编码截胡 vs LLM ReAct 两条腿割裂
- **现状问题**：
  - `comfyDomainExecutor` 使用大量关键词/正则规则在 LLM 之前直接短路返回静态报表，换一种自然语言表达极易漏配或误配；
  - 反过来，LLM ReAct 循环的输出 Schema 仅能产出纯文本、备忘录、标签和节点聚焦，**无法发起参数微调、局部改图或打开工作流等写操作提案**，导致“能聊不能干、能干不能聊”。
- **架构目标**：
  - **显式按钮触发**（如“一键语义分组”“生成交互控制面”）走确定性 Workflow（低延迟、100% 稳定）；
  - **自然语言指令**统一由 LLM + Skill + 原子工具（含确定性对比/分析工具 + 强校验参数改写提案）闭环执行，将规则引擎从“平行截胡大脑”重构为“可被 Agent 调度的确定性原子工具”。

### 1.3 孤岛式聊天入口，缺失产品原生嵌入式触发（Inline / Ambient AI）
- **现状问题**：用户必须主动点开右下角副驾抽屉并手动输入指令。但 ComfyUI 工作流日常工作里 80% 的高频痛点发生在具体操作节点上：
  - 看一个陌生 Custom Node 详情时（`NodeDetailDrawer`）；
  - 在「资料与备忘」写说明或整理装机清单时（`WorkflowSheet`）；
  - 在资产库里勾选 2 个版本工作流想看策略差异时（`BatchActionBar`）；
  - 在 `⌘K` 全局命令面板搜不到字面匹配项时（`CommandPaletteModal`）；
  - 导入一个新工作流 JSON 或 PNG 成果图时（`ImportModal`）。
- **架构目标**：把 Agent 能力“嵌入”产品高频交互点，点击原生上下文按钮即可自动携带当前节点/工作流/选区上下文唤起统一副驾，而非另起多套割裂的 AI 弹窗。

### 1.4 信息盲区：读不到笔记、改不动细粒度参数、看不见视觉素材
- **读不到团队沉淀笔记**：`CompactWorkflowRef` 仅有 `hasCustomNote: boolean`，Agent 无法读取用户在「资料与备忘」中记录的避坑参数与运行心得（团队宝贵私有知识被浪费）。
- **改不动细粒度参数与提示词**：缺少声明式节点参数 Patch 能力，无法通过自然语言精确修改任意 `widgets_values`（采样步数、CFG、分辨率、模型文件名、正反向提示词）。
- **看不见多模态素材**：素材池中的参考图、坏图、报错截图与 `.txt` 提示词内容尚未接入多模态工具链。

---

## 2. 全产品 8 大模块 Agent 能力扩展矩阵

| # | 产品模块与现有组件 | 当前状态 | 目标扩展能力（真实业务痛点） | 最佳实践形态（Agent / Workflow / 确定性） | 优先级 |
| :-: | :--- | :--- | :--- | :--- | :-: |
| **1** | **多轮记忆与跨轮执行**<br>`useProductAgent` / `PiEmbeddedAdapter` | 单轮无状态 | ① 携带近期多轮 `conversationHistory` + 已执行提案摘要；<br>② 支持按工作流维度保持/清空会话；<br>③ 追问与渐进改参无缝衔接。 | 基础运行时协议升级 | **P0** |
| **2** | **精准调参、提示词调优与统一提案**<br>`domainTools` / `skillRegistry` / `PiEmbeddedAdapter` | 仅 5 个只读工具，改图锁死在正则模板 | ① 新增 `read_workflow_note`（读取工作流备忘录与关联素材）；<br>② 新增 `compare_workflows`（结构化跨流对比工具）；<br>③ 新增 `inspect_prompt_nodes`（抽取所有提示词节点与精确 `widgetIndex`）；<br>④ 新增 `comfy-prompt-engineering` 领域 Skill（适配 SDXL / Flux / Qwen / Wan 不同提示词范式）；<br>⑤ ReAct 输出支持声明式 `paramPatches` → 经服务端严格校验后产出可预览、可一键撤销的 `MODIFY_WORKFLOW_GRAPH` 提案，以及 `openWorkflowId` → `OPEN_WORKFLOW` 提案。 | **Skill + 原子工具 + 确定性 Patch 校验引擎** | **P0** |
| **3** | **画布读图与节点详情嵌入式入口**<br>`NodeDetailDrawer` / `GraphCanvas` / `ComfySimulation` | 需手动开抽屉输节点 ID | ① 节点详情抽屉内置「AI 解释此节点」与「溯源上下游」快捷操作；<br>② 多选子图后一键总结子模块功能；<br>③ 结合推演状态解释被剪枝（Pruned）节点原因。 | Inline 触发 → 统一 Pi Agent | **P0** |
| **4** | **资料与备忘面板嵌入式辅助**<br>`WorkflowSheet` | 仅能从抽屉整篇覆盖 | ① 备忘录工具栏内置「AI 生成使用说明」与「AI 提取装机清单」快捷按钮；<br>② 输出为可预览确认、可一键撤回的 `DRAFT_NOTE` 提案；<br>③ 反向通过 `read_workflow_note` 供 Agent 检索团队经验。 | Inline 触发 + `read_workflow_note` 工具 | **P0** |
| **5** | **工作流资产库与全局命令面板**<br>`BatchActionBar` / `CommandPaletteModal` | 仅字面检索、无批量对比入口 | ① `BatchActionBar` 勾选 2 个工作流时出现「AI 深度对比」按钮，精准传入两个目标流 ID 做策略与拓扑差异解读；<br>② `⌘K` 命令面板支持自然语言兜底：“交由 AI 副驾语义检索并解答”。 | Inline 触发 + `compare_workflows` / `search_workspace_workflows` | **P0** |
| **6** | **可观测性到治理的评测闭环**<br>`AgentTraceInspectorModal` / `AgentRegistryModal` | 只看 Trace、改完 Prompt 需回抽屉重新输入 | ① 服务端在开发环境保存可重放的精简请求快照；<br>② Trace 工作台新增「使用当前配置重放（Replay）」按钮，修改 Prompt/Skill 后一键复测同一请求，直观对比前后 DAG 与结果差异。 | Dev-Only 工程闭环（`POST /traces/:id/replay`） | **P0** |
| **7** | **导入自动化与 PNG 反解析**<br>`ImportModal` | 仅静态解析节点数与底模 | ① 支持拖拽 ComfyUI 生成的 **PNG/WebP 成果图** 自动提取内嵌 `workflow` JSON 入库并自动设封面；<br>② 导入后提供可选「AI 自动建档」（单步生成简介、标签、装机清单与显存评估）；<br>③ 拓扑相似度查重提示。 | 确定性元数据解析 + 单步结构化 Workflow | **P1** |
| **8** | **素材池多模态视觉排障 & 真实 ComfyUI 联动**<br>`AssetHubView` / `MediaViewer` / 外部 MCP Tool | 无视觉能力，纯离线静态分析 | ① 附带参考图/坏图（手崩、过曝、黑图）/报错截图，结合工作流参数做多模态联合诊断；<br>② 读取 `.txt` 提示词素材进行优化与双语翻译；<br>③ （P2）可选配置本地 `COMFYUI_API_URL`，调用 `/object_info` 与本地模型目录核对真实缺失节点与权重。 | 多模态 Vision Tool + 可插拔外部 Tool | **P1 / P2** |

---

## 3. 克制边界：明确**不该**引入 Agent 的功能区

为确保产品零延迟、确定性与低成本，以下能力必须保持纯确定性算法，**禁止滥用大模型**：
1. **画布几何布局与交互**：Dagre/分层防重叠排版、对齐工具栏、缩放平移、小地图与连线路径计算；
2. **基础数据管理与精确检索**：JSON 语法校验、指纹去重、收藏/标签精确过滤、排序、网格/列表切换；
3. **系统配置与导入导出**：JSON 备份还原、主题与画布偏好存储、快捷键绑定。

---

## 4. P0 核心协议与工具设计规范

### 4.1 多轮会话与笔记上下文扩展（`WorkflowAssistRequest`）
```ts
export interface AgentConversationTurn {
  role: 'user' | 'assistant';
  text: string;
  /** 本轮已执行或产出的提案摘要，便于下轮追问 */
  actionsSummary?: string;
}

export interface WorkflowAssistRequest {
  // ...既有字段
  /** 近期多轮对话历史（前端裁剪最近 8 轮，单条限长防止上下文膨胀） */
  conversationHistory?: AgentConversationTurn[];
  /** 当前工作流的资料与备忘 Markdown 原文，供 read_workflow_note 按需读取 */
  workflowNote?: string;
  /** 显式指定的跨工作流对比目标 IDs（例如 BatchActionBar 勾选的 2 个流） */
  targetWorkflowIds?: string[];
}
```

### 4.2 新增原子工具规格（`server/agent/packs/flowlens/tools/domainTools.ts`）
| 工具名 | 只读/受控 | 输入参数 | 职责与产出 |
| :--- | :--- | :--- | :--- |
| `read_workflow_note` | 只读 | `{}` | 读取当前工作流的「资料与备忘」Markdown 原文、关联素材与元数据摘要，避免遗漏团队踩坑记录。 |
| `inspect_prompt_nodes` | 只读 | `{}` | 提取当前工作流所有正/反向提示词节点（`CLIPTextEncode*` / `TextEncodeQwen*` 等）的 `nodeId`、`title`、`widgetIndex` 与当前文本，为精准改词提供坐标。 |
| `compare_workflows` | 只读 | `{ leftWorkflowId?: string; rightWorkflowId?: string }` | 从 `activeRawWorkflow`、`peerWorkflows` 与 `workspaceCatalog` 中取出两个目标工作流，计算确定性拓扑差异、底模/量化/采样器差异与增删节点类型。 |

### 4.3 声明式参数安全改写协议（ReAct `paramPatches` → `MODIFY_WORKFLOW_GRAPH`）
模型禁止直接手写整份 ComfyUI Raw JSON（极易破坏连线 ID 或坐标）。相反，模型只需通过 `inspect_workflow_graph` / `inspect_node_neighborhood` / `inspect_prompt_nodes` 查明坐标后，输出声明式补丁：
```ts
interface ReActParamPatch {
  nodeId: string;
  widgetIndex: number;
  newValue: string | number | boolean;
  paramLabel?: string;
}
```
服务端确定性校验器按以下规则落地为 `MODIFY_WORKFLOW_GRAPH` 提案：
1. 核验 `activeRawWorkflow` 存在且 `nodeId` 命中真实节点；
2. 核验 `Array.isArray(node.widgets_values)` 且 `widgetIndex` 在合法边界内（防止越界破坏数组结构）；
3. 核验类型兼容性（数值参数不写入非法对象，字符串参数不截断）；
4. 仅深拷贝修改对应槽位，自动生成清晰的 `operationsSummary`（例如：`节点 #3 (KSampler) 步数：20 → 28`）与 `highlightedNodeIds`，交付前端预览确认与一键撤回（`RESTORE_WORKFLOW_RAW`）。

### 4.4 Trace 一键重放接口（仅 `NODE_ENV=development`）
- `POST /api/v1/assistant/traces/:traceId/replay`
- 服务端从 `AgentTraceStore` 读取该历史 Trace 关联的精简 `replayRequest` 快照，以当前最新的 `PromptRegistry` + `SkillRegistry` 重新执行一次异步任务并实时广播至 `/traces/stream`，返回 `{ replayedTraceId }`，开发者无需离开 Trace 工作台即可完成 **观察 → 改策略 → 重放对比** 的完整调优闭环。

---

## 5. 分阶段实施清单与状态

- **Phase P0（已完成落地并验证）**
  - [x] 沉淀独立全局架构蓝图文档（本文档）
  - [x] 扩展 `WorkflowAssistRequest`（多轮 `conversationHistory` + `workflowNote` + `targetWorkflowIds`）
  - [x] 扩展原子工具注册中心（`read_workflow_note`、`inspect_prompt_nodes`、`compare_workflows`）+ 新增 `comfy-prompt-engineering` Skill
  - [x] 升级 `PiEmbeddedAgentAdapter`：接入多轮历史、精准参数 `paramPatches` 校验引擎、`openWorkflowId` 提案及对比流直通
  - [x] 打通 4 处产品原生 Inline AI 入口（`NodeDetailDrawer`、`WorkflowSheet`、`BatchActionBar`、`CommandPaletteModal`）
  - [x] 新增开发环境 Trace 一键重放（`POST /api/v1/assistant/traces/:traceId/replay` + 工作台「重放验证」按钮）
- **Phase P1（已落地核心能力，Wave 4 补齐闭环）**
  - [x] `ImportModal` 支持 ComfyUI PNG/WebP 成果图反向解析工作流 + 封面自动入库（Wave 4 补齐相似流提醒与一键 AI 自动建档）
  - [x] 素材池与副驾接入多模态视觉排障能力（参考图/坏图/报错截图 + 工作流参数联合分析，Wave 4 补齐 `.txt` 提示词素材读取与 Token 核算）
- **Phase P2（生态进阶）**
  - [ ] 可选对接本地 ComfyUI 服务（`/object_info` 真实节点校验与本地模型核对）
  - [x] Node 侧 Python Proxy 路由透传骨架与 Trace-Replay 回归评测套件（Wave 3 已落地，Wave 4 补齐历史基线对比）；Python FastAPI 后端、OpenCode Python Runtime 与 FlowLens Python Pack 仍未落地
