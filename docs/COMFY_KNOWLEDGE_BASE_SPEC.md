# ComfyUI 能力目录与工作流配方规范

- **状态**：P0-P5 只读链路已完成；可写知识管理暂缓
- **日期**：2026-12-12
- **命名**：本文中的“能力目录”指 Agent 内部的模型、任务与配方表，不是用户侧的「工作流资产库」。
- **目标**：把 FlowLens 的 ComfyUI 模型能力、任务能力、节点配方从“代码里的 if/else”升级为**版本化、可校验、可扩展的产品能力目录**。
- **原则**：不要被当前错误实现约束；以正确能力模型为准，再迁移现有代码。

---

## 1. 核心判断

当前实现本质上是一张写死在 TypeScript 里的 ComfyUI 知识表：

```text
模型支持哪些任务
模型有哪些别名
模型用哪些 UNET / CLIP / VAE 文件
模型用哪些采样参数
模型对应哪些节点和连线
哪些模型不支持
```

这些都属于 **FlowLens 产品领域知识**，不属于 Agent Core，也不属于 Host 基础设施。

因此目标不是继续增加 `if (isZImage)`，而是：

> **知识归数据，解析归 Resolver，构图归 Compiler，宿主只负责加载、注入和展示。**

### 当前实施状态

| 阶段 | 状态 | 说明 |
| :--- | :--- | :--- |
| P0 基线冻结 | ✅ 完成 | 10 个模型/任务组合 + LoRA/超分基线快照 |
| P1 Schema/模型档案 | ✅ 完成 | JSON 目录、zod 校验、Host loader、`knowledge:validate` |
| P2 Resolver | ✅ 完成 | 判别联合解析、未知模型守卫、创建入口接入 |
| P3 Recipe/Compiler | ✅ 完成 | 10 份配方、声明式编译器、LoRA/超分后处理、基线等价测试 |
| P4 Pack/UI 接入 | ✅ 完成 | 创建与空白画布走编译器；模型/任务候选带 canonical override；未知版本/变体/任务拒绝 |
| P5 知识管理 | 🟡 部分完成 | 只读 `/api/v1/assistant/knowledge` 与「ComfyUI 能力目录」只读 UI 已提供；SQLite 覆盖层/导入导出待做 |

旧 `comfyGraphSynthesizer.ts`、`pipelineSynthesizers.ts`、`graphBuilder.ts` 和代码内 `modelCatalog.ts` 已移除，运行时不再依赖模型 `if/else`。

---

## 2. 分层边界

| 层 | 职责 | 允许依赖 | 禁止 |
| :--- | :--- | :--- | :--- |
| Knowledge Data | 模型档案、任务词表、工作流配方、能力矩阵 | JSON / 纯数据 | 任何代码执行、fs、HTTP |
| Knowledge Domain | Schema、Registry、Resolver、Compiler、Validator | 纯 TypeScript、zod | React、Express、SQLite、fs |
| FlowLens Pack | 把能力目录接入创建工具、提案和业务错误 | Core 契约、Knowledge Domain | Host 存储、HTTP |
| FlowLens Host | 读取知识文件、校验、注入 Pack、暴露 API | fs、Express、Pack | 知识解析与构图算法 |
| Agent Core | Runtime / Session / Streaming / Tool / Trace 契约 | 无业务 | ComfyUI 模型知识 |

### 明确不做

- 不把 ComfyUI 模型知识放进 `packages/agent-core`
- 不让 LLM 自由发明节点拓扑
- 不在第一阶段做向量数据库 / RAG
- 不继续维护“未知模型默认 Flux”的隐式兜底

---

## 3. 目标目录

```text
server/agent/packs/flowlens/knowledge/
  types.ts                 # 纯领域类型
  schema.ts                # zod schema
  registry.ts              # 目录索引、别名索引、版本
  resolver.ts              # 意图 + 选择 -> 能力解析结果
  compiler.ts              # 配方 + 参数 -> ComfyWorkflowRaw
  validator.ts             # 跨引用、节点、连线、绑定校验
  errors.ts                # 类型化错误与用户消息
  data/
    tasks.json             # 任务词表
    models/
      flux-1-dev.json
      z-image.json
      qwen-image-2.1.json
      wan-2.1.json
      sdxl.json
      index-tts.json
    recipes/
      flux-1-dev.t2i.json
      flux-1-dev.i2i.json
      flux-1-dev.inpaint.json
      z-image.t2i.json
      qwen-image-2.1.t2i.json
      wan-2.1.video.json
      sdxl.t2i.json
      sdxl.i2i.json
      sdxl.inpaint.json
      index-tts.tts.json
  index.ts

server/agent/hosts/flowlens/
  knowledgeLoader.ts       # fs 读取 + schema 校验 + freeze
  knowledgeRoutes.ts       # 只读能力目录 API
```

说明：

- `knowledge/` 属于 FlowLens Pack，是业务内容。
- `knowledgeLoader.ts` 属于 Host，负责 I/O。
- Pack 不直接读文件；Host 加载后通过 `FlowLensPackServices.knowledge` 注入。
- 前端不直接 import 知识文件；通过 Host API 获取。

---

## 4. 领域模型

### 4.1 ModelProfile

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | string | 是 | 稳定 slug，例如 `z-image-turbo` |
| `family` | string | 是 | 展示家族，例如 `Z-Image` |
| `displayName` | string | 是 | 展示名称 |
| `aliases` | string[] | 是 | 用户可能输入的名称，必须全局唯一 |
| `unsupportedAliases` | string[] | 否 | 已明确不支持的变体名，例如 `SDXL Turbo`、`Flux Schnell`；解析时优先拒绝 |
| `tasks` | TaskKind[] | 是 | 支持的任务，唯一能力来源 |
| `loaders` | LoaderProfile | 是 | UNET / CLIP / VAE 节点与文件 |
| `sampling` | SamplingProfile | 是 | 默认采样参数 |
| `latent` | LatentProfile | 否 | 默认空潜空间节点与尺寸 |
| `conditioning` | object | 否 | 负向条件策略：`text_encode` / `zero_out` |
| `modelSampling` | object | 否 | 例如 AuraFlow shift |
| `requirements` | RequirementProfile | 是 | 模型文件、Custom Nodes、最低显存 |
| `provenance` | Provenance | 是 | 来源、版本、更新时间、参考链接 |
| `notes` | string | 否 | 工程说明 |

### 4.2 LoaderProfile

```json
{
  "unet": {
    "node": "UNETLoader",
    "widgets": {
      "unet_name": "z_image_turbo_bf16.safetensors",
      "weight_dtype": "default"
    }
  },
  "clip": {
    "node": "CLIPLoader",
    "widgets": {
      "clip_name": "qwen_3_4b.safetensors",
      "type": "lumina2",
      "device": "default"
    }
  },
  "vae": {
    "node": "VAELoader",
    "widgets": {
      "vae_name": "ae.safetensors"
    }
  }
}
```

### 4.3 SamplingProfile

```json
{
  "steps": 8,
  "cfg": 1,
  "sampler": "res_multistep",
  "scheduler": "simple",
  "denoise": 1
}
```

### 4.4 WorkflowRecipe

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | string | 是 | 稳定配方 ID |
| `modelId` | string | 是 | 必须引用存在的 ModelProfile |
| `task` | TaskKind | 是 | 必须包含在模型 `tasks` 中 |
| `displayName` | string | 是 | 配方名称 |
| `nodes` | RecipeNode[] | 是 | 节点模板，key 在配方内唯一 |
| `links` | RecipeLink[] | 是 | 只引用已声明节点和端口 |
| `groups` | RecipeGroup[] | 否 | 语义分组 |
| `bindings` | object | 是 | 提示词、种子、尺寸等参数落点 |
| `provenance` | Provenance | 是 | 来源、版本、参考 |
| `notes` | string | 否 | 配方说明 |

### 4.5 RecipeNode

```json
{
  "key": "ksampler",
  "type": "KSampler",
  "title": "KSampler 核心去噪采样器",
  "pos": [1070, 175],
  "size": [270, 240],
  "inputs": [
    { "name": "model", "type": "MODEL" },
    { "name": "positive", "type": "CONDITIONING" },
    { "name": "negative", "type": "CONDITIONING" },
    { "name": "latent_image", "type": "LATENT" }
  ],
  "outputs": [{ "name": "LATENT", "type": "LATENT" }],
  "widgets": [
    "$params.seed",
    "randomize",
    "$model.sampling.steps",
    "$model.sampling.cfg",
    "$model.sampling.sampler",
    "$model.sampling.scheduler",
    "$model.sampling.denoise"
  ]
}
```

### 4.6 变量引用规则

| 引用 | 来源 |
| :--- | :--- |
| `$params.positivePrompt` | 用户/LLM 参数 |
| `$params.negativePrompt` | 用户/LLM 参数 |
| `$params.width` / `$params.height` | 用户/LLM 参数 |
| `$params.seed` | 参数或 Host 注入 |
| `$model.loaders.*` | ModelProfile |
| `$model.sampling.*` | ModelProfile |
| `$model.latent.*` | ModelProfile |

Compiler 只允许解析白名单变量；未知引用必须报错。

### 4.7 TaskDefinition

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | TaskKind | 是 | `t2i` / `i2i` / `inpaint` / `video` / `tts` |
| `label` | string | 是 | 展示名称 |
| `aliases` | string[] | 是 | 受支持的任务别名 |
| `unsupportedAliases` | string[] | 否 | 明确不支持的任务变体，例如 `文生视频`、`换脸`、`扩图` |
| `workflowName` | string | 是 | 工作流标题中的任务后缀 |
| `tagName` | string | 是 | 任务标签展示名 |
| `defaultPositivePrompt` | string | 是 | 未提供提示词时的默认正向提示词 |
| `defaultNegativePrompt` | string | 是 | 默认负向提示词，可为空 |
| `supportsLora` | boolean | 是 | 是否允许 LoRA 后处理 |
| `supportsUpscale` | boolean | 是 | 是否允许超分后处理 |

任务展示名、标签和默认提示词属于知识数据，Compiler 不再硬编码任务 `if/else`。

---

## 5. 解析契约

禁止再使用：

```ts
interface WorkflowSynthesisSpec {
  modelFamily: ...
  unsupportedModel?: string
}
```

改为判别联合：

```ts
type WorkflowResolution =
  | {
      status: 'ready';
      modelId: string;
      recipeId: string;
      task: TaskKind;
      params: WorkflowParams;
    }
  | {
      status: 'needs_model';
      task: TaskKind;
      candidates: ModelSummary[];
      message: string;
    }
  | {
      status: 'needs_task';
      requestedModel?: ModelSummary;
      candidates: TaskSummary[];
      message: string;
    }
  | {
      status: 'unsupported';
      code:
        | 'UNKNOWN_MODEL'
        | 'UNSUPPORTED_MODEL_VERSION'
        | 'UNSUPPORTED_MODEL_VARIANT'
        | 'UNSUPPORTED_TASK'
        | 'UNSUPPORTED_TASK_VARIANT'
        | 'AMBIGUOUS_MODEL';
      requestedModel?: string;
      task?: TaskKind;
      message: string;
      candidates: ModelSummary[];
    };
```

### 解析规则

1. 可点击候选发起的重试会携带 `workflowOverride = { modelId, task }`；显式 id 优先于自由文本。
2. 命中模型的 `unsupportedAliases`（如 `SDXL Turbo`、`Flux Schnell`）→ `UNSUPPORTED_MODEL_VARIANT`。
3. 模型家族命中但版本不在档案中（如 `Flux.2`、`Wan 2.3`）→ `UNSUPPORTED_MODEL_VERSION`，不得回退到旧版本。
4. 命中任务的 `unsupportedAliases`（如 `文生视频`、`换脸`）→ `UNSUPPORTED_TASK_VARIANT`，并给出最近的受支持任务候选。
5. 再从任务词表识别 `TaskKind`；未提到任务时返回 `needs_task`，除非产品显式配置 `defaultTaskId`。
6. 再从模型档案的标识（`id` / `displayName` / `aliases`）做最长匹配。
7. 命中模型：
   - 模型不存在 → `UNKNOWN_MODEL`
   - 模型存在但任务不在 `tasks` → `UNSUPPORTED_TASK`
   - 匹配多个模型 → `AMBIGUOUS_MODEL`
   - 全部通过 → `ready`
8. 未命中模型：
   - **推荐**：返回 `needs_model`，由 UI 让用户选择
   - **不允许**：静默默认 Flux
9. 所有 `unsupported` / `needs_model` / `needs_task` 都不得产生 `proposal` / `artifact` / 数据库写入。

### 默认任务策略

推荐配置：

```ts
creation.defaultTaskId: null
```

含义：创建新工作流必须明确任务或由 UI 选择，不静默套用 `t2i`。  
如果产品确实需要默认任务，必须显式配置 `defaultTaskId`，且仅在该模型支持该任务时生效。

### 默认模型策略

推荐配置：

```ts
creation.defaultModelId: null
```

含义：创建新工作流必须明确模型或由 UI 选择。  
如果产品确实需要“无脑默认”，必须显式配置 `defaultModelId`，并在 UI 中展示。

---

## 6. 编译契约

```ts
compileWorkflow(request: ReadyWorkflowRequest, catalog: ComfyKnowledgeCatalog): CompiledWorkflow
```

输出：

```ts
interface CompiledWorkflow {
  raw: ComfyWorkflowRaw;
  modelId: string;
  recipeId: string;
  knowledgeVersion: string;
  requirements: RequirementProfile;
  noteMarkdown: string;
  tags: string[];
}
```

### 编译规则

1. 只允许从已验证的 Recipe 编译。
2. 节点类型、节点数量、连线关系不得由 LLM 决定。
3. LLM 只能填写：
   - 提示词
   - 尺寸
   - 种子
   - 可配置参数
4. 编译完成后再次执行结构校验。
5. 编译结果必须是确定性的，除种子外不产生随机结构。
6. 输出 `knowledgeVersion` 和 `recipeId`，写入 Trace。

---

## 7. 校验规范

### 构建时校验

```bash
npm run knowledge:validate
```

必须校验：

- JSON Schema / zod 结构合法
- 模型 ID 唯一
- 别名全局唯一
- 任务 ID 合法
- Recipe 引用的模型存在
- Recipe 的 task 在模型 `tasks` 中
- Node key 唯一
- Link 源/目标节点存在
- Link 端口存在且类型兼容
- Group 引用节点存在
- Binding 目标存在
- 变量引用合法

### 启动时校验

Host 启动加载能力目录时必须再次校验：

- 失败则拒绝启动，不允许带着损坏能力目录运行
- 记录 `knowledgeVersion`

### 测试时校验

- 每个模型 × 每个支持任务至少一个配方测试
- 每个不支持组合至少一个拒绝测试
- 每个配方生成结果的 golden snapshot
- 别名词表和错误消息回归测试

---

## 8. 迁移计划表

| 阶段 | 目标 | 主要交付物 | 验收标准 |
| :--- | :--- | :--- | :--- |
| P0 基线冻结 | 先固定当前正确行为，避免重构期间继续漂移 | 全模型/任务组合测试、false-positive 测试、当前构图快照 | 测试覆盖所有现有模型与任务；未知模型不会创建 |
| P1 Schema 与模型档案 | 把模型能力从代码迁到数据 | `types.ts`、`schema.ts`、`models/*.json`、`knowledge:validate` | 6 个模型档案通过校验；别名/任务与当前行为一致 |
| P2 Resolver 替换 | 用判别联合替换 `WorkflowSynthesisSpec` | `resolver.ts`、`errors.ts`、能力目录 API | `ready/needs_model/needs_task/unsupported` 全部有测试；未命中不默认 Flux 或 t2i |
| P3 Recipe 与 Compiler | 用声明式配方替换 `pipelineSynthesizers.ts` 的 if/else | `recipes/*.json`、`compiler.ts`、`validator.ts` | 每个配方生成图与旧输出等价；无模型 if/else |
| P4 接入 Pack 与 UI | 创建工具与驾驶舱使用新能力目录 | `handleCreateWorkflow` 接入、模型选择器、错误建议、Trace 元数据 | 用户可选择模型；不支持时展示能力表；不产生写入 |
| P5 知识管理 | 支持后续扩展与覆盖 | 知识版本、导入/导出、可选 SQLite 覆盖层 | 新增模型只改数据与测试，不改 Core/Host 逻辑 |

### 依赖顺序

```text
P0 -> P1 -> P2 -> P3 -> P4 -> P5
```

不允许跳过 P0 直接重构构图，否则无法判断行为是否退化。

---

## 9. 接入点改造

### 移除

```text
parseSynthesisSpecFromIntent
WorkflowSynthesisSpec
unsupportedModel?: string
pipelineSynthesizers.ts 中的 isFlux / isQwen / isWan / isZImage 分支
```

### 保留

```text
GraphBuilder
ComfyWorkflowRaw 数据结构
现有 ComfyUI 分析、校验、提案、撤销链路
```

### 新增

```text
ComfyKnowledgeCatalog
resolveWorkflowRequest()
compileWorkflow()
validateKnowledge()
knowledgeLoader
knowledge catalog API
```

### Pack 服务注入

```ts
interface FlowLensPackServices {
  workspace?: WorkspaceReadPort;
  comfyUi?: ComfyUiProbePort;
  knowledge?: ComfyKnowledgeCatalog;
}
```

Host 加载 JSON 后注入，Pack 不读文件。

---

## 10. 验收标准

### 功能

- [ ] 新增模型只需要新增 `models/*.json`、`recipes/*.json` 和测试
- [ ] 不支持模型返回明确错误，不创建任何工作流
- [ ] 支持模型 + 不支持任务返回明确错误
- [ ] 未指定模型返回 `needs_model` 或显式配置的默认模型
- [ ] LLM 不能决定节点拓扑
- [ ] 所有配方生成结果通过结构校验

### 工程

- [ ] Knowledge Domain 无 React / Express / fs / SQLite 依赖
- [ ] 构建时与启动时都执行 schema 校验
- [ ] 所有别名、任务、配方有唯一性和交叉引用校验
- [ ] 每个模型至少一个 golden workflow 测试
- [ ] Trace 记录 `knowledgeVersion`、`modelId`、`recipeId`
- [ ] 错误消息由统一 Formatter 生成

### 产品

- [ ] 创建入口有模型选择或明确提示
- [ ] 错误提示展示“模型 + 支持任务”
- [ ] 用户可查看当前支持的能力目录
- [ ] 不支持时绝不静默降级

---

## 11. 工程标准

1. **Fail closed**：未知模型、未知任务、未知变量一律失败，不兜底。
2. **数据与算法分离**：模型知识不写在 resolver/compiler 里。
3. **稳定 ID**：逻辑只依赖 `modelId` / `recipeId`，不依赖 displayName。
4. **版本化**：能力目录、模型档案、配方都有版本。
5. **可移植**：JSON 字段可直接映射 Python/Pydantic。
6. **纯函数优先**：resolver/compiler 不读环境变量、不读文件、不发请求。
7. **最小信任**：LLM 只填参数，不生成拓扑。
8. **先验证再编译**：编译前验证引用，编译后再验证结构。
9. **可观测**：Trace 记录知识版本与命中配方。
10. **不做过度抽象**：第一阶段只抽取真实存在的 6 个模型，不为假想模型设计复杂 DSL。

---

## 12. 非目标

- 不做通用 ComfyUI 节点自动发现 DSL
- 不做任意 JSON 转工作流的自由编辑器
- 不做向量检索式 RAG 作为创建来源
- 不让用户上传未校验的模型配方直接执行
- 不把 ComfyUI 知识放入 Agent Core

---

## 13. 风险与对策

| 风险 | 对策 |
| :--- | :--- |
| Schema 漂移 | 构建时 + 启动时双层校验 |
| Recipe 与 ComfyUI 版本不兼容 | requirements 记录节点/模型；本地 `/object_info` 核验 |
| 别名冲突 | 全局唯一校验 |
| 中文模型名识别不全 | UI 模型选择器；未识别时 `needs_model`，不默认 Flux |
| 旧版本模型被误当新版本 | 版本声明守卫；`Flux.2` / `Wan 2.3` 等返回 `UNSUPPORTED_MODEL_VERSION` |
| 模型变体被误当基础模型 | 模型档案 `unsupportedAliases`；`SDXL Turbo` / `Flux Schnell` 等返回 `UNSUPPORTED_MODEL_VARIANT` |
| 任务变体被误当受支持任务 | 任务档案 `unsupportedAliases`；`文生视频` / `换脸` / `扩图` 明确拒绝并给出最近替代任务 |
| 未提到任务时生成错误任务 | `needs_task` + 可点击任务候选；不静默套用 `t2i` |
| LLM 乱生成节点 | 只允许选择 model/recipe，拓扑由 Compiler 决定 |
| 重构导致已有模型退化 | P0 基线快照 + P3 golden diff |
| 能力目录变成第二套代码 | 数据只描述能力与节点，不写条件逻辑 |

---

## 14. 最终形态

```text
用户意图
  -> Task Resolver
  -> Model Alias Resolver
  -> Capability Matrix
  -> Recipe Selection
  -> Declarative Compiler
  -> Structural Validator
  -> Proposal
  -> Host Persistence
```

一句话：

> **ComfyUI 能力目录负责“什么模型、什么任务、什么配方是对的”；LLM 只负责理解用户想做什么；任何不确定都必须显式提示，不能静默生成。**
