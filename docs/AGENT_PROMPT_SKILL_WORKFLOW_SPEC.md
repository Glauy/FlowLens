# FlowLens Agent 工程规范：Prompt 分层治理、Skill 技能包、Workflow 编排与可观测性

> **文档定位**：本规范用于统一 FlowLens（ComfyUI 工作流资产库与工程工作台）在 **TS Node 过渡阶段** 与未来 **Python FastAPI 目标后端** 之间的 Agent 架构标准，消除黑盒提示词、概念混用与不可维护的规则硬编码。
>
> **补充说明**：本文保留为 FlowLens 当前实现的工程规范；通用资产模型、Workflow/Skill/Tool/Task 的目标格式与多产品复用边界见 [`AGENT_PRODUCT_MODEL.md`](./AGENT_PRODUCT_MODEL.md)。Skill 数量以服务端 registry 为准（当前 6 个）。

---

## 1. 四层认知与执行架构（核心边界）

为避免“把所有规则塞进一个超大 System Prompt”或“所有事情都盲目交给自由循环”，FlowLens 严格划分以下四个正交层级：

| 层级 | 本质 | 职责边界 | 典型特征 | FlowLens 实例 |
| :--- | :--- | :--- | :--- | :--- |
| **L1 · Tool（原子工具）** | 纯确定性代码函数（手脚） | 精确读图、搜索目录、抽取权重、校验补丁；**不包含主观业务经验** | 强类型入参/出参、0 幻觉、可单元测试 | `inspect_workflow_graph`, `extract_deployment_bom`, `search_workspace_workflows`, `inspect_node_neighborhood`, `load_skill` |
| **L2 · Skill（领域技能包）** | 可声明的领域经验 SOP + 关联工具列表 | 沉淀“解决某类单点问题的最佳工程方法、避坑清单与输出格式” | **按需加载（渐进式披露）**、可编辑、跨 Node/Python 迁移（当前为 TS 常量 + workspace 覆盖文件） | `comfy-graph-reading`, `comfy-preflight-diagnostics`, `comfy-deployment-bom`, `comfy-library-curation`, `comfy-graph-authoring`, `comfy-prompt-engineering` |
| **L3 · Workflow（固定工作流）** | 确定性工序骨架 + 局部动态环节 | 解决**“步骤顺序固定，但个别环节需要理解/归纳”**的高频核心任务 | 可预测、低延迟、头尾工具兜底（防幻觉） | 画布语义分组（扫图 Tool → 语义分组 LLM → 拓扑修复 Tool）、分步导览、调参控制面、运行前体检、画布局部改写 |
| **L4 · Agent Loop（自主多步循环）** | 有界 ReAct 循环（思考 → 调工具 → 观察） | 解决**没有预设工作流**的开放式问答与跨库复合任务 | 最多 N 步有界收敛（默认 4 步）、动态调用 `Tool` 与 `load_skill` | “对比我库里两个 Flux 流并列出缺失插件与安装目录” |

### 为什么需要 Skill，而不能只有 Workflow 或一个总 Prompt？
1. **防止上下文污染**：ComfyUI 涵盖读图、显存排错、装机 BOM、模型选型、局部改写等截然不同的知识域。全部硬塞进主 System Prompt 会导致提示词臃肿、Token 浪费与注意力互相干扰。
2. **渐进式披露（Progressive Disclosure）**：主 Agent 默认只读取轻量级 Skill 目录索引（ID + 一句话适用场景）；仅在命中相关意图或模型主动调用 `load_skill` 时，才将完整经验 SOP 注入当前推理上下文。这与 **Pi Agent**、**OpenCode (`SKILL.md`)** 及未来 **Python LangGraph / PydanticAI** 生态完全对齐。
3. **Skill 串联构成 Workflow**：单点经验沉淀为 Skill，高频稳定场景通过代码编排固定工序（Tool + Skill + LLM + Tool），长尾开放场景由 Agent Loop 动态编排。

---

## 2. 系统提示词分层治理（Prompt Governance）

系统提示词属于产品核心资产，由产品架构负责维护，但绝不应散落写死在各个业务文件里。FlowLens 实行 **Prompt Registry 集中注册 + 双层权限隔离**：

### 2.1 双层结构
每个注册提示词均拆分为两段，最终由服务端统一拼装：

1. **`coreContract`（底层工程契约 · 代码锁定 · 只读）**
   - 包含：严格 JSON 输出格式契约、禁止编造不存在节点 ID 的事实红线、可撤销提案协议字段定义。
   - **不可由界面随意修改**：防止误编辑导致前端解析崩溃或画布写坏。
2. **`policy`（业务策略与风格模板 · 可查看 / 可编辑 / 一键恢复默认）**
   - 包含：角色定位、领域判断启发式规则（如分组粒度、显存风险关注点、回复风格与结构偏好）。
   - 支持标准双花括号变量插值（如 `{{loadedSkills}}`、`{{availableTools}}`）。
   - 编辑后持久化保存在服务端配置目录（配置 `FLOWLENS_WORKSPACE_DIR` 时存于 `<workspace>/.flowlens/agent_registry_overrides.json`，未配置时存于本地开发目录 `.flowlens-dev/agent_registry_overrides.json`），随时支持一键 Reset 还原出厂默认值。

### 2.2 全局系统提示词盘点
当前全系统共收口管理 **2 套核心系统提示词**，不允许在业务代码中再私自硬编码散落提示词：

| Prompt ID | 所属模块 | 职责 | 可配置策略重点 |
| :--- | :--- | :--- | :--- |
| `pi_copilot_core` | Pi 嵌入式工程副驾（Agent Loop） | 负责多步工具调用决策、结合加载的 Skill 回答工作流与资产库问题、产出结构化提案 | 回答风格、ComfyUI 工程侧重点、何时调用工具与加载 Skill 的策略 |
| `workflow_semantic_organizer` | 画布「AI 语义重建功能分组」Workflow | 将 ComfyUI 节点与连线按功能子图划分为 2~7 个有序中文模块 | 模块命名偏好、参数/桥接节点归属策略、分组数量粒度 |

---

## 3. 标准 Skill 注册表规范

每个 Skill 在服务端 `SkillRegistry` 中均具备统一声明结构（未来迁往 Python 可直接映射为 `SKILL.md` Frontmatter + Body 或 SQLite 表）：

```json
{
  "id": "comfy-preflight-diagnostics",
  "name": "运行体检与显存避坑",
  "category": "diagnostics",
  "description": "排查 ComfyUI 工作流显存占用、步数/CFG 与蒸馏 LoRA 冲突及断路风险。",
  "triggers": ["体检", "报错", "显存", "OOM", "冲突", "步数", "CFG", "排查"],
  "toolNames": ["inspect_workflow_graph", "inspect_node_neighborhood", "extract_deployment_bom"],
  "instructions": "结构化 SOP 经验清单（支持界面编辑与恢复默认）",
  "enabled": true
}
```

### 3.1 内置 6 个核心领域 Skill
1. **`comfy-graph-reading`（工作流读图与信号溯源）**：按执行拓扑顺序解读链路，解释核心参数对画质与性能的影响。
2. **`comfy-preflight-diagnostics`（运行体检与显存避坑）**：识别 Flux / SDXL / Qwen / Wan 显存档位、FP8/GGUF 量化、Lightning/Turbo 加速 LoRA 与步数/CFG 冲突、大图未启用 `VAEDecodeTiled` 等高频坑点。
3. **`comfy-deployment-bom`（装机清单与插件溯源）**：规范化输出模型权重文件名、ComfyUI 标准落盘目录（`models/diffusion_models/`、`models/text_encoders/` 等）与 Custom Node 插件安装建议。
4. **`comfy-library-curation`（资产库检索与版本选型）**：跨库召回匹配工作流、客观对比两个版本的节点与精度取舍、生成高价值检索标签。
5. **`comfy-graph-authoring`（节点改写与骨架搭建）**：局部画布改写与骨架生成时的端口兼容、可撤销边界与防破坏规范。
6. **`comfy-prompt-engineering`（提示词工程与跨底模调优）**：针对 SDXL / Flux / Qwen-Image / Wan 的提示词范式，读取并精准改写正反向提示词节点。

---

## 4. 混合执行闭环与多步 ReAct 规范

用户请求进入 `/api/v1/assistant/tasks` 后，执行路径明确可控：

```text
用户请求 (POST /api/v1/assistant/tasks)
  │
  ├─► [1. 意图与任务路由 (agent.router)]
  │     ├─► 命中高频确定性 Workflow（分步导览 / 控制面 / 体检卡片 / 双流对比 / 局部改写 / 语义分组）
  │     │     └─► 走固定工程脚本/混合流水线 → 直接输出富交互卡片 + 可撤销提案
  │     │
  │     └─► 开放式工程问答 / 跨库检索 / 装机剖析 / 自由咨询
  │           ├─► [2. Skill 按需匹配 (skill.select)]：渐进式披露，自动挂入最相关 Skill（最多 2 个）
  │           ├─► [3. Prompt 装配 (prompt.assemble)]：从 PromptRegistry 拼装 coreContract + editablePolicy + Skill + Tool 目录
  │           └─► [4. 有界 ReAct 循环 (最多 4 步)]
  │                 ├─► LLM 决策 (llm.<provider>)
  │                 │     ├─► action = "call_tool" → 执行原子工具 (tool.<name>) → 回写 Observation 进入下一步
  │                 │     └─► action = "final_answer" → 跳出循环
  │                 └─► [5. 提案校验封装 (proposal.validate)] → [6. SSE 流式推送 (sse.stream_output)]
```

### 关键工程守则
- **零浪费快速收敛**：对于普通问候（如“你好”）或已有足够上下文的问题，模型在第 1 步直接输出 `final_answer`，不产生冗余工具调用。
- **循环护栏**：严格限制最大步数（`MAX_REACT_STEPS = 4`）与重复调用检测，防止无限死循环或 Token 失控。
- **跨模型协议兼容**：对 Gemini、DeepSeek、GLM（经 OpenCode Go 或直连）统一走结构化 JSON 协议，同时兼容模型直接输出 `answer` 字段的降级解析。

---

## 5. 环境标准与可观测性规范

1. **统一环境标准（禁止私造按功能命名的 Debug 环境变量）**
   - 服务端统一以 `NODE_ENV`（`development` / `production`）通过共享模块 `server/config/runtimeEnv.ts` 判定运行环境。
   - 前端统一以 Vite 标准 `import.meta.env.DEV` / `import.meta.env.MODE` 判定。
2. **对话流与可观测性彻底解耦**
   - **AI 副驾面板**：面向产品最终用户，仅展示自然语言回复、产品级交互卡片与可撤销提案。
   - **Agent 可观测性工作台（Trace Workbench）**：仅在 `development` 模式启用，通过独立 SSE 流 `/api/v1/assistant/traces/stream` 实时推送每次执行的 `Trace` 与 `Span`；支持 **执行图谱（DAG） / 时序瀑布 / 链路概览** 三视图切换，直观呈现 `router`、`skill`、`prompt`、`tool`、`llm`（多步）、`proposal`、`sse` 的因果链路与黑盒载荷。

---

## 6. 后端 API 契约（Node TS 过渡 ⇄ Python FastAPI 平滑迁移）

以下标准接口前后端已完全解耦，后期切换 Python FastAPI 后端只需按同一契约实现，前端零改动：

| 端点 | 方法 | 职责 |
| :--- | :--- | :--- |
| `/api/v1/assistant/profiles` | `GET` | 获取当前 Agent 运行时暴露的副驾档位 |
| `/api/v1/assistant/tasks` | `POST (SSE)` | 提交工作流/资产库任务并流式返回产品级事件 |
| `/api/v1/assistant/registry` | `GET` | 读取 Prompt 模板、Skill 技能包、原子 Tool 注册表全量元数据 |
| `/api/v1/assistant/prompts/:id` | `PUT` | 更新指定 Prompt 的可编辑策略段（自动保留锁定契约） |
| `/api/v1/assistant/prompts/:id/reset` | `POST` | 将指定 Prompt 恢复为系统出厂默认 |
| `/api/v1/assistant/skills/:id` | `PUT` | 启用/停用 Skill，或编辑其触发词与 SOP 指令 |
| `/api/v1/assistant/skills/:id/reset` | `POST` | 将指定 Skill 恢复为系统出厂默认 |
| `/api/v1/assistant/traces` | `GET / DELETE` | 开发环境查询或清空 Trace 缓存 |
| `/api/v1/assistant/traces/stream` | `GET (SSE)` | 开发环境实时异步订阅 Agent Trace 更新 |
