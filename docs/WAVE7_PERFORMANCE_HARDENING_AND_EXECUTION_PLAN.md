# FlowLens Wave 7：性能优化、大规模资产支撑、安全边界与本机试跑闭环计划

> **文档定位**：本计划基于全局代码与打包产物的全量审查结果制定，聚焦“从可用工具迈向重度日用工作台”的三大核心目标：**首屏与大库性能跃升（P0）**、**部署安全边界与工程质量收敛（P0/P1）**、**本机 ComfyUI 一键试跑与成果自动回流闭环（P2）**。严格按 **P0 → P1 → P2** 顺序分步落地，每步均配套自动化回归测试与真实构建验收。

---

## 一、全局目标与分阶段清单

### P0：首屏瘦身、大库流畅度与部署安全边界（最优先）

| 编号 | 模块与目标 | 具体落地方案 | 验收标准 |
| :--- | :--- | :--- | :--- |
| **W7-P0-1** | **首屏主包瘦身与冗余依赖清理** | 1. 在 `MainLayout.tsx` 对 `AssetHubView`、`AgentCopilotDrawer` 及 `LibraryView.tsx` 内的 `CommandPaletteModal`、`ImportModal` 实施 `React.lazy` + `Suspense` 按需加载<br>2. 在 `indexedDbRepository.ts` 将 `sampleData.ts`（1,242 行）改为仅在空库首次初始化时动态 `import()`<br>3. 从 `package.json` 移除零引用的 `motion` 依赖并同步剔除 `vite.config.ts` 无效分包规则 | 入口主包 `index.js` 体积显著下降；非首次打开或未触发弹窗时不加载冗余模块；依赖安全审计零告警 |
| **W7-P0-2** | **大库轻量摘要查询（去 `rawJson` / 缩略图分层）** | 1. 在 `IWorkspaceStorageRepository`、`StorageService`、`IndexedDbStorageRepository` 与 `SqliteWorkspaceRepository` + HTTP 路由新增 `getAllWorkflowSummaries()`（返回轻量 `WorkflowSummaryRecord`，不携带庞大 `rawJson` 字段）与 `getAllAssetSummaries()`<br>2. 将 `AppSidebar.tsx`、`LibraryView.tsx`、搜索统计面板等仅需元数据展示的消费者切换为摘要查询，仅在打开画布、导出或相似度计算时按需读取完整记录 | 300+ 工作流库场景下切换视图、打开左侧栏无需全量反序列化所有节点 JSON，内存占用显著降低 |
| **W7-P0-3** | **部署安全边界开关（共享/云端模式防护）** | 1. 服务端增加可选访问口令门禁 `FLOWLENS_ACCESS_TOKEN`（支持 `Authorization: Bearer` 或 `X-FlowLens-Token` 请求头；未设置时保持本机零配置免登体验，设置后自动保护所有 `/api/v1/storage/*` 写操作、全量备份导入与 AI 调用接口；前端提供统一内存会话口令输入弹窗，不落盘浏览器存储）<br>2. ComfyUI 连接器增加服务端地址策略开关 `FLOWLENS_ALLOW_CUSTOM_COMFY_URL`（开发环境默认允许自定义本机地址；生产环境默认锁定仅连接服务端预设的 `COMFYUI_API_URL`，需显式开启才允许前端传入目标地址） | 单机开发保持零配置流畅；启用口令或生产环境部署后未授权写请求返回 `401`，外部访客无法通过连接器探测内网主机 |

---

### P1：超大画布渲染性能、模块收敛与端到端 HTTP 回归

| 编号 | 模块与目标 | 具体落地方案 | 验收标准 |
| :--- | :--- | :--- | :--- |
| **W7-P1-1** | **超大工作流画布视口裁剪（Viewport Culling）+ 模块拆分** | 1. 从 `GraphCanvas.tsx`（2,170 行）抽取纯计算与视口裁剪工具 `src/components/WorkflowReader/canvasViewportUtils.ts`（节点包围盒计算、带安全缓冲区 480px 的可见节点集合、可见连线集合及缩放分级细节判定）<br>2. 在 `GraphCanvas.tsx` 对主节点层与常规连线层启用视口裁剪（保持选区、组框与搜索高亮节点始终可见，不影响小地图与适配视图计算） | 200+ 节点工作流平移缩放时仅渲染视口及缓冲区域内的节点与连线，DOM 规模大幅下降 |
| **W7-P1-2** | **HTTP 路由集成测试体系建立** | 新增 `tests/http_api.test.ts` 并接入 `npm test`：真实启动 Express API 路由（覆盖 `/api/health`、`/api/v1/system/capabilities`、`/api/v1/storage/*` 摘要查询/版本快照/备份校验、访问口令 `401/200` 鉴权、`/api/v1/comfyui/*` 目标锁定与 `verify-workflow`、`/api/v1/assistant/registry`） | 前后端接口契约与鉴权边界每次测试自动真实验证 |
| **W7-P1-3** | **历史遗留文件收敛与权威架构文档更新** | 1. 清理无业务价值的 `src/services/` 旧透传目录（确认零引用后移除）<br>2. 补充 `SYSTEM_ARCHITECTURE_SPEC.md` 最新架构与安全边界说明，并在 `docs/` 清晰标注未实施的远期预研文档 | 仓库目录职责单一，无死代码与过期蓝图干扰 |

---

### P2：本机 ComfyUI 一键试跑与成果自动回流闭环（可选运行态增强）

| 编号 | 模块与目标 | 具体落地方案 | 验收标准 |
| :--- | :--- | :--- | :--- |
| **W7-P2-1** | **本机 ComfyUI 队列推送与成果自动回收** | 1. 服务端 `server/services/comfyUiConnector.ts` 新增受控只读/队列代理接口：<br>   - `POST /api/v1/comfyui/queue-prompt`：接收 ComfyUI API Prompt JSON，校验节点结构后转发至已校验通过的 ComfyUI `/prompt` 接口并注入唯一 `client_id`<br>   - `GET /api/v1/comfyui/prompt-status/:promptId`：查询 `/history/:promptId` 与 `/queue` 状态并返回执行进展及输出图像列表<br>   - `GET /api/v1/comfyui/output-image`：受控白名单读取 ComfyUI `/view` 返回的光栅图像（限制 PNG/WebP/JPEG 与 20MB 上限，校验文件名不含路径穿越），供前端保存为工作流 `output` 资产并可自动设为封面<br>2. 前端 `LocalComfyVerifyCard.tsx` 与 `ReaderView.tsx` 联动：通过本机环境核验后，支持点击「推送本机试跑」，实时轮询排队/完成状态，成功后自动拉回出图关联到当前工作流（无封面时自动补齐封面）并刷新「素材关联」面板 | 在本机运行 ComfyUI 时，可在 FlowLens 调参 → 环境核验 → 一键试跑 → 成果自动回流归档，形成端到端创作闭环；无本机 ComfyUI 时降级提示清晰、不干扰离线阅读 |
| **W7-P2-2** | **Wave 7 全量回归与在线验收** | 扩展 `tests/http_api.test.ts` 覆盖试跑队列校验、目标白名单与输出文件名安全检查；完成 `vite build`、`tsc --noEmit`、`bun audit`、`npm test` 及服务在线接口全量验收 | 全部检查 100% 通过，构建产物无告警 |

---

## 二、实施进度追踪

- [x] Wave 7 P0 / P1 / P2 全局计划文档沉淀
- [x] **P0-1**：首屏组件懒加载、`sampleData` 动态按需加载与冗余依赖清理
- [x] **P0-2**：双引擎（IndexedDB + SQLite）工作流/素材轻量摘要查询与前端列表切换
- [x] **P0-3**：服务端可选访问口令保护（`FLOWLENS_ACCESS_TOKEN`）与 ComfyUI 目标锁定策略
- [x] **P1-1**：`GraphCanvas` 视口裁剪工具抽离与超大画布可见性过滤
- [x] **P1-2**：Express HTTP 接口与鉴权集成测试（`tests/http_api.test.ts`）
- [x] **P1-3**：`src/services/` 旧透传壳清理与架构文档同步
- [x] **P2-1**：本机 ComfyUI 受控队列试跑（`/prompt`、`/history`、`/view`）与成果自动回流关联
- [x] **P2-2**：全量构建、类型检查、依赖审计、全套测试与在线接口验收
