# FlowLens 多形态画布布局视图架构规范 (Multi-Morphology Layout Views)

> 版本：v1.0  
> 状态：已实现并验证  
> 关联模块：`src/types/workflow.ts` · `src/hooks/organizer/layoutViewStore.ts` · `src/hooks/useWorkflowOrganizer.ts` · `src/components/WorkflowReader/header/LayoutStrategyMenu.tsx`

---

## 1. 背景与核心问题

在 ComfyUI 工作流阅读与精调场景中，同一个工作流在画布上存在多种合理的阅读与排布形态（如原作者排布、按拓扑依赖整理、按技术角色归类、按业务功能链聚类、由大模型语义重建子图分组等）。

此前的单槽持久化模型（每个 `workflowId` 仅存储 1 份扁平 `WorkflowLayoutRecord`）存在四类结构性断点：

1. **单槽覆写丢失**：从「AI 语义分组」或「手工精调布局」切换至「原始布局」查看连线时，原有的分组框、节点坐标与子图折叠状态会被直接覆盖丢失。
2. **「切换视图」与「触发重算」耦合**：每次点击布局项都无条件重跑算法，无法零延迟、零 Token 成本地在已生成过的形态间来回切换。
3. **身份谱系丢失**：`local` 功能重组与 `AI` 语义重组共用同一个 `functional` 标识；一旦在任何布局下微调了一个节点位置，状态即退化为模糊的 `custom`，丢失“当前画布究竟处于哪种基础形态、由哪个 AI 模型生成、是否经过人工微调”的上下文。
4. **真源与视图边界模糊**：画布坐标重构属于展示层的**多视图预设（Layout Views）**，而非复制工作流副本（Workflow Fork）。工作流的 `rawJson`、版本历史、素材绑定与标签始终保持唯一真源（Single Source of Truth）。

---

## 2. 核心设计原则：真源唯一 · 视图多态 · 切换与重算分离

### 2.1 三层职责划分

| 层级 | 存储载体 | 职责边界 |
| :--- | :--- | :--- |
| **工作流真源层 (Model)** | `workflows.raw_json` + `workflow_versions` | 唯一节点列表、连接拓扑、控件参数、模型依赖与版本快照。布局变更**绝不**派生新工作流副本。 |
| **多形态视图缓存层 (View Slots)** | `workflow_layouts.layout_json.views` | 为同一工作流维护最多 5 个平行形态槽位（`LayoutViewId`），各自独立保存坐标、分组框、子图折叠、方向、微调状态与生成元数据。 |
| **画布历史栈 (Session History)** | 内存撤销/重做栈（30 步） | 记录用户在当前会话内的连续布局切换、节点拖拽与子图操作，`Ctrl/Cmd+Z` 可跨越视图切换无损回退。 |

### 2.2 五种平行形态标识 (`LayoutViewId`)

| 视图 ID | 中文名称 | 英文标签 | 生成来源与特征 |
| :--- | :--- | :--- | :--- |
| `original` | 原始形态 | `Original` | 提取工作流 JSON 自带 `pos` 与原 `groups`；支持在本地微调，并可随时一键还原作者原坐标。 |
| `smart` | 拓扑整理 | `Topology` | 保留原有分组/已折叠子图，消除重叠、按依赖层级梳理走线。 |
| `semantic` | 规范阶段 | `Canonical` | 按模型加载、提示词、条件控制、采样、解码、输出 6 大技术角色归类重排。 |
| `functional` | 本地功能 | `Functional` | 零等待本地图拓扑划分，按编辑重绘、超分放大、精修等功能链路分组。 |
| `functional_ai` | AI 语义 | `AI Semantic` | 由大模型结合提示词与信号流向重建功能模块分组；独立保存 `providerId`、`model`、`summary` 与 `generatedAt`，**不会被本地功能重组覆盖**。 |

*(兼容说明：`quick` / `advanced` 历史枚举归一化至 `smart`；`custom` 历史记录迁移为 `activeViewId = 'smart'` 且 `isModified = true`，不再丢失基础形态谱系。)*

---

## 3. 数据契约设计 (`WorkflowLayoutRecord`)

为保持服务端 SQLite、全量备份及 `.flowlens.json` 便携包零破坏升级，`WorkflowLayoutRecord` 保留所有既有顶层字段（与当前激活视图保持同步），并新增多视图槽位字典 `views`（浏览器 IndexedDB 已停用，仅作为历史数据来源说明）：

```typescript
export type LayoutViewId = 'original' | 'smart' | 'semantic' | 'functional' | 'functional_ai';

export interface LayoutViewAiMeta {
  providerId?: string;
  model?: string;
  summary?: string;
  generatedAt: number;
}

export interface LayoutViewSlot {
  viewId: LayoutViewId;
  direction: LayoutDirection;
  nodePositions: Record<string, { x: number; y: number }>;
  groupPositions: Record<string, [number, number, number, number]>;
  organizedGroups?: ComfyGroup[];
  subgraphs: SubgraphDefinition[];
  viewport?: { x: number; y: number; zoom: number };
  /** 用户是否在该形态基础上手动拖拽了节点或折叠/编排了子图 */
  isModified?: boolean;
  /** 工作流节点/连线拓扑发生增删改后，非当前视图或未重排的槽位标记为待更新 */
  isStale?: boolean;
  /** 生成或最后对齐时的工作流拓扑签名 (sorted node IDs + links) */
  topologySignature?: string;
  /** AI 语义重组元数据 */
  aiMeta?: LayoutViewAiMeta;
  /** 若用户在已生成形态上做了微调，可缓存最近一次算法/AI 原始基准用于一键还原 */
  cleanBaseline?: {
    direction: LayoutDirection;
    nodePositions: Record<string, { x: number; y: number }>;
    groupPositions: Record<string, [number, number, number, number]>;
    organizedGroups?: ComfyGroup[];
    subgraphs: SubgraphDefinition[];
  };
  updatedAt: number;
}
```

顶层 `WorkflowLayoutRecord` 补充字段：
- `activeViewId?: LayoutViewId`
- `isModified?: boolean`
- `aiMeta?: LayoutViewAiMeta`
- `views?: Partial<Record<LayoutViewId, LayoutViewSlot>>`

---

## 4. 状态机：「切换视图」vs「显式重跑」

| 用户意图 / 操作 | 状态机决策 | 持久化行为 |
| :--- | :--- | :--- |
| **点击已存在缓存的形态** | **瞬时无损切换 (`selectOrApplyView`)** | 直接恢复该槽位的坐标、分组、子图折叠与 `isModified` 状态，**绝不重新计算**。 |
| **点击尚未缓存的局部/本地形态** | **首次计算一次并写入槽位** | 运行对应布局算法，建立该槽位缓存（附带 `cleanBaseline`），并切换激活视图。 |
| **点击已缓存形态上的「重排 `↻`」** | **显式覆盖重跑 (`recomputeLayoutView`)** | 重新运行该策略，清空 `isModified`/`isStale` 并更新 `cleanBaseline`。 |
| **在 AI 区域切换服务商或具体模型** | **仅更新草稿配置** | **绝不自动触发请求**；用户需显式点击下方「使用 `<model>` 重建语义分组」确认触发，成功后写入 `functional_ai` 槽位。 |
| **切换排布方向 (`LR` / `TB`)** | **按当前激活形态安全处理** | 1) 若当前为 `original`，仅更新默认排布方向偏好，不改动原版坐标；2) 若当前为 `functional_ai`，仅调用本地 `runCompoundLayout` 对既有 AI 分组重新排向，**零 Token 重请求大模型**；3) 若当前为 `smart/semantic/functional`，按新方向刷新该策略。 |
| **手工拖拽节点或子图编排** | **原地脏标记 (`isModified = true`)** | 只更新当前激活槽位；该槽位会保留 `cleanBaseline`，支持用户随时点击「还原该形态初始排布」恢复算法态。 |
| **工作流被 AI 改图 / 参数调优 / 版本回滚** | **增量对齐当前视图，其余缓存标脏** | 将新节点补位、移除已删除节点，并在保留的其它槽位打上 `isStale = true`，提示用户按需点击重排，而不是静默覆写。 |

---

## 5. UI 呈现规范

1. **顶部「画布形态」触发按钮**：清晰呈现当前处于哪一种形态（`原始` / `拓扑整理` / `规范阶段` / `本地功能` / `AI 语义`），如有手工微调则安静标注 `· 已微调`，如有拓扑变更待适配则标注提示点，不再笼统显示为黑盒的 `自定义`。
2. **策略下拉面板分层**：
   - **原始视图**：作为第一类平等视角置于顶部或独立区块，标注是否已缓存，支持随时无损切回对比，并提供「还原原作坐标」恢复入口。
   - **本地整理形态 (`Topology` / `Canonical` / `Functional`)**：区分「点击切换（已保存）」与右侧小图标按钮「重排 ↻ / 还原微调」。
   - **AI 语义重组 (`AI Semantic`)**：独立卡片区展示当前是否已有缓存视图及所用模型摘要；支持先选定模型、再显式点击触发重建；已生成后可随时在「AI 语义」与其它形态之间秒切对比。
