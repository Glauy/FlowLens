# FlowLens 全链路审查与闭环加固报告

> **报告日期**：2026-12-11
> **审查范围**：前端工作流库 / 画布阅读器 / 素材中心 / AI 副驾、Node 服务端、Agent 运行时、服务端 SQLite 工作区、导入导出与备份、生产启动。
> **判定口径**：本报告只把「用户能进入、能看到结果、失败有出口、数据可持久化、可撤销或可导出再导入」视为闭环；单纯“代码存在”或“成功路径能点一次”不算闭环。

---

## 一、先理清目标：产品必须闭合的 5 条主链路

| 闭环 | 入口 | 预期结果 | 闭环判定（本次采用） |
| :--- | :--- | :--- | :--- |
| **1. 收录闭环** | 拖入 JSON / API Prompt / PNG·WebP / 归档包，或新建空白流 | 工作流可被再次打开并完整还原 | 入库后 `rawJson` 必须是画布可解析的 UI 图；重复导入不丢笔记；失败有错误提示 |
| **2. 理解闭环** | 工作流库 → 画布 / 深链接 `#/workflow/:id` | 节点、参数、分组、模拟运行可读 | 深链接能初始化存储；不存在/损坏的工作流有“重试 / 返回”出口，不能无限加载 |
| **3. 执行闭环** | 绑定输入素材 → 模拟/真实运行 → 出图回流 | 出图自动进入「素材关联」，可设封面 | 执行必须使用**原始工作流图**，不能使用画布投影；归档不可重复写入 |
| **4. 复用闭环** | 导出单流归档 / 批量归档 / 全量备份 → 再导入 | 工作流、笔记、标签、素材、版本可还原 | 导出的格式必须能被本应用导入；服务端唯一键/外键约束不导致恢复失败 |
| **5. 副驾闭环** | 提问 → 提案 → 应用 → 结果可见 → 撤销 | 每个动作有明确状态和回退路径 | 不允许“标记已执行但画布无变化”；撤销失败要有错误反馈；跨视图动作要能落地 |

> **2026-12-11 最终存储决策（覆盖此前口径）**：浏览器 IndexedDB 是初始版本历史产物，**已彻底停用并从代码中删除**。服务端 SQLite + 真实工作区目录是唯一存储；浏览器只是无状态客户端。开发环境未设置 `FLOWLENS_WORKSPACE_DIR` 时默认使用 gitignored 的 `.flowlens-dev/workspace`。旧 IndexedDB 数据不读取、不合并、不自动迁移。详见 `docs/ADR_001_SERVER_ONLY_STORAGE.md`。

**本次审查的结论**：主链路已从“多处断点”收敛为“可演示、可验证的闭环”，但仍有一批 P1/P2 体验与治理问题留在第八节，不应被误认为全部完成。

---

## 二、审查方法与证据

1. **静态审查**：按前端流程、存储/数据完整性、Agent 运行时三个域分线阅读调用链，重点检查异步错误、状态陈旧、投影/原始数据混用、服务端存储契约差异。
2. **编译与测试**：
   - `npm run lint`（`tsc --noEmit`）通过；
   - `npm test` 通过（39 项，含新增 `tests/flow_closure.test.ts`）；
   - `npm run build` 通过；
   - `npm start` 在 Windows 下以 production 模式启动成功。
3. **真实浏览器走查**（Playwright，开发服务器）：
   - 首屏库加载、网格选择、批量操作条出现；
   - 拖入 **API Prompt JSON** → 成功入库 → 直接进入画布 → 6 节点完整渲染；
   - 深链接到不存在的工作流 → 出现“无法打开工作流 / 重试 / 返回工作流库”；
   - 模拟运行 → 出图预览 → 素材关联计数刷新；
   - 素材中心搜索框过滤；文本素材卡片读取真实内容；
   - 控制台错误数为 0（此前每次进入页面都有 `/agent-sessions` 503 噪音）。
4. **SQLite 后端实测**（production + 临时工作区）：
   - capabilities 返回 `mode=sqlite-workspace`；
   - 两个 `key='custom'` 自定义分类均写入成功且 key 自动唯一化；
   - 工作流写入 → 版本写入 → 删除工作流 → 版本级联清空；
   - 浏览器在 SQLite 模式下导入 API Prompt 并打开画布成功。

---

## 三、P0：会直接打断主链路、已修复

### F-01 API Prompt 导入后保存了无法打开的原始对象

- **现象**：ComfyUI “Save (API Format)” 的 JSON 导入后，列表显示节点数正常，但打开画布 `raw.nodes` 为 `undefined`，阅读器崩溃/空白；备份与归档包继续传播坏数据。
- **根因**：`parseComfyUIWorkflow` 用转换后的 `raw` 计算节点数，却把原始 API JSON 字符串直接写进 `record.rawJson`。
- **修复**：
  - API 格式入库时持久化规范化后的 UI 图；
  - 新增 `normalizeComfyWorkflowRawJson()`，打开旧记录时自动修复并回写；
  - API 输入名写入 `api_widget_names`，避免 KSampler 等按位置猜参数导致“seed 显示成 steps”和导出错位；
  - 归档包内历史版本若为 API 格式，也做同样归一化。
- **验证**：新增测试断言 `record.rawJson.nodes` 存在、参数导出保持 `seed=42 / steps=20`；浏览器实际导入后 KSampler 正确显示 `seed / steps / cfg / sampler_name / scheduler / denoise`。

### F-02 折叠子图后，运行与 API 导出使用了“投影图”

- **现象**：用户把阶段折叠为子图后点击模拟/真实运行或导出 API Prompt，提交的是含合成 `Subgraph` 节点的投影画布，真实 ComfyUI 会缺节点/断输入。
- **根因**：`ReaderView` 把 `effectiveCanvasRaw = organizer.projectedRaw ?? raw` 同时交给了渲染、运行 Hook 和 API 导出。
- **修复**：运行与 API 导出一律使用原始 `raw`；投影图只用于画布呈现。
- **验证**：代码路径收敛为单一来源；`convertComfyWorkflowToApiPrompt` 对 `Subgraph` 的跳过行为保持原有测试覆盖。

### F-03 深链接 / 存储初始化缺失导致永久加载

- **现象**：直接打开 `#/workflow/:id`（分享链接、书签、删除后的“最近打开”）时，IndexedDB 不播种、SQLite 不初始化；ID 不存在或读取失败时只有“正在加载 ComfyUI 画布...”，没有返回按钮。
- **修复**：
  - `main.tsx` 启动时预热 `StorageService.initialize()`；
  - 阅读器加载前显式 `await initialize()`，并区分“未找到 / 读取异常”，提供重试与返回；
  - 库列表初始化/读取失败不再永久骨架屏，展示错误与重试；
  - 素材中心加载失败也有可见提示；
  - IndexedDB `openDB` 失败不再缓存 rejected Promise，允许恢复后重试。
- **验证**：浏览器深链接无效 ID 正常出现错误页；控制台无未处理错误。

### F-04 批量导出的文件无法再导入，且会生成垃圾工作流

- **现象**：批量选择 → “导出 JSON” 得到 `{ flowlens_version, workflows: [...] }`；重新拖入时被当成 API Prompt，生成 3 个 `Unknown` 节点的工作流，原工作流/笔记/标签全丢。
- **修复**：新增 `flowlens-workflow-batch` 协议，批量导出 = 多个完整 `FlowLensPortableBundle` 的集合；导入端识别该格式后逐包调用既有的单流还原逻辑，笔记、标签、素材、版本一并恢复。
- **验证**：新增批量归档校验测试；浏览器内动态调用 `exportWorkflowBatchBundle` 得到 `format=flowlens-workflow-batch`、2 个完整 bundle。

### F-05 SQLite 自定义分类 key 冲突导致建档与备份恢复失败

- **现象**：界面创建自定义分类固定 `key='custom'`，而 SQLite `categories.key` 是 UNIQUE；第二个自定义分类或含多个 custom 的 IDB 备份恢复到 SQLite 时直接 500/回滚。
- **修复**：
  - 新建分类使用 `custom_<categoryId>` 唯一 key；
  - 服务端 `saveCategory` 检测 key 冲突时自动生成稳定后缀，兼容历史数据；
  - `TagDimension` 类型支持 `custom_${string}`。
- **验证**：SQLite 仓库测试连续写入两个 `key='custom'` 分类成功且 key 唯一；production API 实测同样通过。

### F-06 全量备份超过 16MB 无法恢复

- **现象**：SQLite 备份会把所有素材内联为 base64；约 12MB 原始素材就会超过全局 `express.json` 的 16MB 限制，导出成功但无法恢复；素材上传也有同样问题。
- **修复**：对 `/api/v1/storage/*` 单独使用 128MB JSON 解析器，其他 API 仍保持 16MB。
- **验证**：`npm start` production 模式启动正常；存储路由正常解析大 JSON（逻辑路径已覆盖，超大文件仍建议后续改为流式）。

### F-07 删除 IndexedDB 工作流遗留版本快照，迁移 SQLite 时外键失败

- **现象**：IDB 删除工作流未清 `workflow_versions`；全量备份带上孤儿版本，导入 SQLite 时 `FOREIGN KEY` 报错整包回滚。
- **修复**：IDB 删除事务纳入 `workflow_versions` 并按其 `workflowId` 索引清理。
- **验证**：SQLite 版本级联删除实测通过；IDB 逻辑由同一删除事务覆盖。

---

## 四、P1：严重影响体验或数据可信度、已修复

| 编号 | 问题 | 修复与验证 |
| :--- | :--- | :--- |
| **F-08** | 默认网格视图没有选择控件，批量标签/导出/删除/AI 对比不可达 | 卡片左上角新增选择按钮（悬停显现、选中常亮）；浏览器实测出现“已选 1 项”批量条 |
| **F-09** | “名称排序”升序实际为 Z→A | 统一 `direction` 计算；浏览器实测 A→Z |
| **F-10** | 从素材池引用后阅读器不刷新，素材“消失” | 引用后回调 `handleRefreshWorkflowAssets`；浏览器实测计数 2→3 且新素材即时出现 |
| **F-11** | 模拟结果“归档”可重复点击，重复写入素材与关联 | 归档时先清空 `capturedOutputs`，避免双击重复 |
| **F-12** | Agent 对话历史在首屏可能用空本地缓存覆盖服务端会话 | 增加 hydration gate：远端探测完成前不镜像本地状态；同时仅在 SQLite 模式访问会话接口，消除 IDB 模式 503 噪音 |
| **F-13** | 从工作流库让 Agent 分组时只跳转、标记“已执行”但画布无变化 | 新增待应用分组队列；跳转后在目标画布 hydration 完成后自动应用；单测覆盖 defer 行为 |
| **F-14** | Agent 撤销失败无反馈；撤销“创建工作流”后下游动作仍引用已删除 ID | 撤销包 try/catch 并将错误写回消息；撤销 CREATE 时清空 `createdWorkflowIds` 对应槽位 |
| **F-15** | 画布自由文本“对比两个工作流”不发送 peer 工作流，服务端只能返回“未能获取完整节点结构” | 画布场景下检测到“对比/比较/差异/diff”时也构建 peer payload |
| **F-16** | 阅读器部分保存覆盖 `rawJson`（绑定素材后改封面/重命名会回退绑定参数） | 所有部分更新先读取最新记录再合并保存；避免陈旧 `workflow` 快照写回 |
| **F-17** | 参数编辑 / 回滚 / AI 改图后 `fingerprint` 不更新，导致重复导入判断与出图归属错误 | 所有写回 `rawJson` 的路径重算 `computeFingerprint` |
| **F-18** | 素材中心顶部搜索框在素材页无效；“上传素材入库”空态按钮无效 | 素材页新增真实搜索输入；上传 CTA 通过 `onRequestUpload` 接到主布局状态 |
| **F-19** | SQLite 模式文本素材预览显示 `/api/...` URL；Agent 图片附件过滤掉服务端素材 | 文本查看器与卡片缩略图对 URL 内容按需 fetch；Agent 附件将服务端图片转为 data URL 后再发送 |
| **F-20** | Windows 下 `npm start` / `npm run clean` 不可用 | 改用 `cross-env` + `node -e fs`，`tsx` 移入 dependencies，声明 Node >=22.18；production 实测启动 |
| **F-21** | 未知 `/api/*` 在 production 落回 `index.html`，前端得到 HTML 而非 404 | 增加 `/api` JSON 404 中间件；`/api/v1/nonexistent` 实测 404 JSON |
| **F-22** | `FLOWLENS_WORKSPACE_DIR=workspace` 因目录不存在被静默拒绝，切换到 IndexedDB 造成“库消失” | 接受简单目录名（仍拒绝空值、占位词、`..`）；单测覆盖 |
| **F-23** | 存储模式口径不透明：用户不知道当前数据在服务端 SQLite 还是浏览器 IndexedDB；双库存在分裂风险 | **最终决策：停用 IndexedDB。** 删除 IDB Repository 与 `VITE_STORAGE_DRIVER`；服务端 SQLite 成为唯一后端；空 env 默认 `.flowlens-dev/workspace`；设置页/侧边栏/全局横幅展示服务端存储健康状态；旧 IDB 数据不自动迁移。详见 `ADR_001_SERVER_ONLY_STORAGE.md` |
| **F-24** | 服务端模式无本地兜底后，存储请求挂起会让首屏/弹窗无限等待 | 能力探测 5s 超时；Storage API 默认 30s、备份 300s、素材 120s 超时；素材选择/绑定/封面/关联工作流/版本面板补齐错误态与重试 |
| **F-25** | Agent 分组撤销调用全局 `organizer.undo()`，后续拖拽/参数操作会撤错对象 | 新增精确布局快照 `captureLayoutSnapshot / restoreLayoutSnapshot`；应用分组前捕获、撤销时只恢复该次分组前布局 |
| **F-26** | `FLOWLENS_ACCESS_TOKEN` 开启后，Trace 实时流使用 `EventSource` 无法携带口令，3 秒无限重连；固化用例用裸 `fetch` 401 | Trace SSE 改为 `apiFetch` + ReadableStream（可带 token）；固化用例改用 `apiFetch` |
| **F-27** | 全量备份导入不校验格式、不恢复 Agent 会话、旧版 API 格式 rawJson 仍可能进入新库 | 增加备份字段校验；备份包含并恢复 `agent_sessions`；导入时自动归一化旧 API-format 工作流与版本快照 |
| **F-28** | 服务端首次并发请求可能重复打开 SQLite 连接/重复初始化，存储路由依赖显式 `/initialize` | `ensureDb` / `initialize` 增加 in-flight Promise 复用；所有存储路由执行前幂等 `repo.initialize()` |
| **F-29** | 大库对比受前端 peer 12 条 / 4MB 预算限制，且画布中强制以当前工作流为 primary，用户明确点名的两个工作流可能被忽略 | 对比改为服务端按 workflowId 直读 SQLite 补全缺失图（不再依赖前端上传）；`findComparisonPair` 优先采用用户明确点名的两个工作流 |
| **F-30** | OpenCode 运行时只做单次问答，体检/对比/创建/改写等结构化任务退化为文本；提案类型不全 | OpenCode 调用模型前先执行共享 `executeServerComfyDomainTask` 确定性快路径；提案统一使用 `buildPiProposalActions` |
| **F-31** | OpenCode Provider 仅按模型名前缀猜测，忽略前端显式 `providerId` | 显式 provider 映射 + `OPENCODE_PROVIDER_ID` 覆盖 + 模型推断兜底 |
| **F-32** | 偏好读取把 `opencode-product-copilot` 强制改回 Pi；`fast-structured-agent` 只是展示 | 移除强制归一化；Pi fast profile 改为单次调用、禁用工具循环 |
| **F-33** | 客户端 SSE 只识别 `\n\n`，Python/OpenCode 的 CRLF 流会卡住；中止的 Trace 误记 completed | 任务流/Trace 流兼容 LF/CRLF 与最后一帧；abort 时 Trace 记录客户端中止 |

---

## 五、闭环状态矩阵

| 链路 | 当前状态 | 已经闭合的部分 | 仍需注意 |
| :--- | :--- | :--- | :--- |
| 收录 | ✅ 基本闭环 | JSON / API Prompt / 图片 / 单流归档 / 批量归档；重复导入保留笔记；失败提示 | 超大工作流（>20MB）仍受浏览器导入上限约束 |
| 理解 | ✅ 基本闭环 | 深链接初始化、缺失/损坏出口、画布渲染、模拟运行、节点定位 | 真实 ComfyUI 仍需用户本机环境；未做自动化 ComfyUI 真机回归 |
| 执行 | ✅ 基本闭环 | 原始图执行、输入底图上传、WS/SSE 进度、出图回流、杜绝重复归档 | 真实队列仅在模拟网关与本机接口层验证，需真实 ComfyUI 端到端回归 |
| 复用 | ✅ 单流/批量闭环 | 单流 `.flowlens.json`、批量归档、服务端全量备份、版本快照 | 全量备份仍是“合并恢复”，不会删除备份中不存在的记录；见第八节 |
| 副驾 | ✅ 主路径闭环 | 提案预览/应用/撤销、库→画布分组延迟应用、会话持久化、图片附件 | 分组撤销仍是“最近一次画布撤销”，后续其他布局操作会干扰；见第八节 |

---

## 六、验证清单（可复现）

```bash
# 1. 类型检查
npm run lint

# 2. 自动化测试（39 项）
npm test

# 3. 生产构建
npm run build

# 4. Windows 生产启动（另开终端）
npm start
# 预期日志：
# [FlowLens Server] http://0.0.0.0:3000 (production) | Storage=SQLite(<cwd>/.flowlens-dev/workspace) | AgentRuntime=pi-embedded
```

浏览器验收（开发模式，服务端 SQLite 工作区）：

1. `/#/workflows` → 首屏从服务端工作区读取，控制台 0 error；
2. 拖入 API Prompt JSON → 成功横幅 → “直接进入画布” → 6 节点且 KSampler 参数标签正确；
3. `/#/workflow/不存在ID` → “无法打开工作流” + 重试/返回；
4. 网格卡片左上角选择 → 底部出现批量操作条；
5. 排序选择“名称排序” → A→Z；
6. 打开任一带素材工作流 → 素材关联 → “从素材池引用” → 计数立即 +1；
7. 素材中心 → 搜索框输入 → 列表即时过滤；
8. 画布“模拟运行” → 出图预览 → “归档”只写入一次。

服务端 SQLite 验收（`FLOWLENS_WORKSPACE_DIR=.tmp-workspace-e2e npm start`）：

1. `/api/v1/system/capabilities` 返回 `mode=sqlite-workspace` 且 `configured=true`；
2. 连续写入两个 `key='custom'` 分类成功；
3. 导入 API Prompt 后画布可打开；
4. 删除工作流后其版本列表为空；
5. 清空 `FLOWLENS_WORKSPACE_DIR` 后服务端自动使用 `.flowlens-dev/workspace`，前端可正常读写；
6. 导入工作流后重启服务端，`workflows/summaries` 仍返回同一条记录，`rawJson` 仍为可打开的 6 节点 UI 图。

---

## 七、回归护栏（以后改代码必须守住）

1. **入库即校验**：任何导入格式在写入前必须能通过“`rawJson` → 画布节点数组”的自检；不得把 API 对象原样落库。
2. **执行只认原始图**：渲染可以使用投影/子图，运行、API 导出、版本对比必须以 `raw` 为源。
3. **服务端唯一契约**：新增字段只维护服务端 SQLite/HTTP 契约；涉及 UNIQUE/FK 的字段必须有迁移或冲突消解策略。禁止重新引入浏览器业务数据存储。
4. **动作必须有出口**：每个 Agent 提案动作必须有“可见结果 + 生效状态 + 撤销或明确不可撤销说明”，禁止只标记已执行。
5. **列表必须有失败态**：初始化/读取失败必须退出骨架屏，提供错误与重试。
6. **导出必须可再导入**：新增导出格式时，同时补一条 round-trip 测试。
7. **Windows 可运行**：脚本不得依赖 `NODE_ENV=` 前置或 `rm -rf` 等 Unix 语法。

---

## 八、未闭环 / 建议下一波（按优先级）

| 优先级 | 问题 | 为什么还没做 | 验收标准 |
| :--- | :--- | :--- | :--- |
| **P1** | 全量备份是 merge-only：不删除备份中不存在的记录；文件系统写入不在 SQL 回滚范围 | 需要明确“替换 / 合并”产品语义与文件回滚策略 | 恢复前选择模式；替换模式可精确还原；失败不留下半套文件 |
| **P1** | Trace replay 丢弃 >280KB 截图、只保留 4 个 peers、120s/60s 超时短于 Agent 自身预算 | 需要重做 replay 存储预算与超时策略 | 典型带截图/多步 ReAct 的 trace 可无损重放并通过 eval |
| **P2** | SQLite 文件名映射对非 ASCII / 超长 ID 有碰撞风险，Windows 保留名（CON/NUL）会失败 | 需要稳定哈希文件名 + 旧文件迁移 | 任意合法 ID 可写入且可读回 |
| **P2** | OpenCode 适配器忽略 `providerId`，按模型名猜提供商；Profile 选择对 Pi 只是展示 | 需要统一模型路由与 profile 语义 | 设置中选择的 provider/model 在 OpenCode 运行时生效 |
| **P2** | 全量备份在内存中拼 base64，超大工作区有 OOM 风险 | 需要流式导出/导入 | 1GB 级素材可导出恢复且峰值内存可控 |
| **P2** | `package.json` 仍叫 `react-example`，缺少 README / 运行说明 | 不影响流程，属工程整洁度 | 包名、版本、README、`.env` 说明与产品一致 |
| **P2** | 无 React/DOM 自动化测试，当前浏览器验收靠人工 | 需要引入 Playwright 测试工程 | 关键 5 条链路进入 CI |

---

## 九、本轮改动索引

| 文件 | 作用 |
| :--- | :--- |
| `src/lib/parser/workflowParserAndExporter.ts` | API 格式归一化、`api_widget_names`、旧记录修复、参数导出对齐 |
| `src/lib/parser.ts` | 导出 `normalizeComfyWorkflowRawJson` |
| `src/lib/workflowBundle.ts` | 批量归档协议、批量导出/导入、版本快照归一化 |
| `src/components/WorkflowLibrary/import/workflowIngestionService.ts` | 批量归档识别与还原 |
| `src/components/WorkflowLibrary/library/useLibraryWorkflows.ts` | 批量导出、加载失败态、排序修复、自定义分类 key、数据变更通知 |
| `src/components/WorkflowLibrary/library/LibraryContentArea.tsx` | 错误态与重试 |
| `src/components/WorkflowLibrary/WorkflowCard.tsx` | 网格批量选择 |
| `src/components/WorkflowLibrary/BatchTagModal.tsx` | 失败恢复、错误提示 |
| `src/components/WorkflowLibrary/LibraryView.tsx` | 导入/批量标签后刷新侧边栏 |
| `src/components/WorkflowReader/ReaderView.tsx` | 存储初始化、缺失/损坏出口、原始图执行、防陈旧覆盖、待应用分组 |
| `src/components/WorkflowReader/reader/useWorkflowControlEdits.ts` | API 导出使用原始图、指纹重算 |
| `src/components/WorkflowReader/sheet/useWorkflowSheetController.ts` | 素材引用后刷新 |
| `src/components/WorkflowReader/node/NodePortsAndWidgets.tsx` | API 输入名优先展示 |
| `src/components/WorkflowReader/verify/useLocalComfyRunner.ts` | 防重复归档 |
| `src/components/AssetLibrary/AssetHubView.tsx` | 加载失败态、搜索/上传接线 |
| `src/components/AssetLibrary/hub/AssetHubHeaderBar.tsx` | 素材搜索输入 |
| `src/components/AssetLibrary/hub/AssetHubItems.tsx` | 文本缩略图读取真实内容 |
| `src/components/MediaViewer/TextViewerView.tsx` | 服务端文本 URL 读取 |
| `src/components/AgentCopilot/AgentCopilotDrawer.tsx` | 服务端图片素材转 data URL |
| `src/components/Layout/MainLayout.tsx` | 素材页搜索/上传接线、库分组延迟队列 |
| `src/hooks/useProductAgent.ts` | 会话 hydration gate、撤销错误处理、创建 ID 清理、defer 回调 |
| `src/hooks/agent/agentSessionStore.ts` | 会话历史只同步到服务端 SQLite |
| `src/hooks/agent/agentActionExecutor.ts` | 指纹重算、库分组延迟应用 |
| `src/hooks/agent/agentContextBuilder.ts` | 画布自由文本对比包含 peers |
| `src/hooks/agent/pendingCanvasGroups.ts` | 新增跨视图待应用分组队列 |
| `src/lib/storage/index.ts` | 服务端唯一后端、存储健康状态、启动日志 |
| `src/lib/storage/types.ts` | `StorageModeSource` / `ActiveStorageModeInfo` 契约（仅服务端） |
| `src/lib/storage/remoteSqliteRepository.ts` | 服务端工作区 503 文案、分类请求超时策略 |
| `src/components/WorkflowReader/AssetPickerModal.tsx` | 素材读取/操作错误态与重试 |
| `src/components/WorkflowReader/BindAssetModal.tsx` | 素材读取、绑定/解绑/上传错误态与重试 |
| `src/components/WorkflowLibrary/CoverPickerModal.tsx` | 封面库读取与设置错误态 |
| `src/components/AssetLibrary/AssignToWorkflowModal.tsx` | 工作流列表/关联操作错误态 |
| `src/components/WorkflowReader/WorkflowVersionsPanel.tsx` | 版本读取/删除失败提示 |
| `src/hooks/useWorkflowOrganizer.ts` | 精确布局快照捕获/恢复（Agent 分组撤销） |
| `src/hooks/useAgentTraces.ts` | 带口令的 fetch SSE 实时流 |
| `server/storage/routes/routeHelpers.ts` | 所有存储路由幂等初始化 |
| `server/storage/sqliteWorkspaceRepository.ts` | SQLite 连接/初始化并发复用 |
| `server/storage/sqlite/backupService.ts` | 备份字段校验、Agent 会话、旧 rawJson 归一化 |
| `server/agent/packs/flowlens/tools/domain/inspectionHandlers.ts` | 对比时按 ID 从服务端 SQLite 补全缺失工作流图 |
| `server/agent/packs/flowlens/tools/comfyIntentHelpers.ts` | 显式点名两个工作流时优先采用该对比对 |
| `server/agent/hosts/flowlens/adapters/openCodeAdapter.ts` | 确定性快路径、Provider 映射、OpenCode 系统约束、结构化提案 |
| `server/agent/hosts/flowlens/adapters/piEmbeddedAdapter.ts`、`server/agent/packs/flowlens/reactSchemaAndContext.ts` | `fast-structured-agent` 单次调用/禁用工具语义 |
| `src/lib/llm/workflowLlmClient.ts` | 优先选择已配置 Provider |
| `src/lib/preferences.ts` | 不再强制改写 OpenCode profile |
| `src/lib/backend/workflowApiClient.ts`、`src/hooks/useAgentTraces.ts` | LF/CRLF SSE 与最后一帧兼容 |
| `docs/AGENT_RUNTIME_ARCHITECTURE_AND_SWITCH.md` | 运行时能力矩阵与 Pi→OpenCode 切换规范 |
| `src/lib/storage/indexedDbRepository.ts`、`src/lib/storage/idb/*` | **已删除**（历史 IndexedDB 存储层） |
| `src/components/Settings/SettingsModal.tsx` | 加载服务端存储状态与最新 capabilities |
| `src/components/Settings/tabs/AssistantAndDataSettingsTabs.tsx` | 设置页服务端 SQLite 状态、路径、数据归属与警告 |
| `src/components/Common/StorageModeBanner.tsx` | 服务端不可用/未配置时的全局提示 |
| `src/App.tsx` | 挂载服务端存储提示 |
| `.env.example` | 服务端唯一存储与默认 `.flowlens-dev/workspace` 说明 |
| `server/storage/sqlite/taxonomyStore.ts` | 分类 key 冲突消解 |
| `server/storage/workspaceRuntime.ts` | 空 env 默认 `.flowlens-dev/workspace`；接受未创建目录名 |
| `server.ts` | 存储大请求体、API 404 JSON |
| `package.json` | Windows 兼容脚本、Node 版本、tsx 运行时依赖 |
| `tests/flow_closure.test.ts` | 本轮回归测试（导入、批量归档、分组 defer、服务端存储、分类冲突、默认工作区） |
| `docs/ADR_001_SERVER_ONLY_STORAGE.md` | 停用 IndexedDB、服务端唯一存储的正式决策记录 |
| `docs/FLOW_REVIEW_AND_CLOSED_LOOP.md` | 本报告 |

---

## 十、结论

本轮不是“再加几个功能”，而是把产品从**功能点堆叠**拉回到**可交付闭环**：

- 收录进去的东西一定能打开；
- 打开的东西一定能找到出口（包括失败）；
- 画布上看到的组织方式不会污染真正的执行图；
- 导出的东西能被同一产品吃回去；
- Agent 说“已执行”时，画布/数据上确实发生了变化；分组撤销只回退该次分组；
- 服务端 SQLite 成为唯一数据源，浏览器刷新、换设备、清缓存都不会造成“另一半库”；旧 IndexedDB 作为历史产物不再参与运行时；
- 服务端不可用/超时不再表现为无限等待，关键弹窗都有错误提示与重试出口。

下一轮应优先处理第八节的三个 P1：**精确分组撤销、全量备份替换语义、对比召回**。这三项不解决，产品仍会在“重度日用”场景下出现信任损耗。
