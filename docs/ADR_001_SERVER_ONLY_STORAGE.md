# ADR-001：停用浏览器 IndexedDB，服务端 SQLite 成为唯一存储

- **状态**：已接受（Accepted）
- **日期**：2026-12-11
- **决策人**：产品 / 工程
- **影响范围**：`src/lib/storage`、设置页存储状态、Agent 会话持久化、服务端工作区配置、部署文档

---

## 1. 背景

初始版本为了让应用在没有后端时也能“开箱即用”，采用了双存储：

- 浏览器 `IndexedDB`：默认零配置；
- 服务端 `SQLite + FLOWLENS_WORKSPACE_DIR`：配置后启用。

实际运行中暴露出三类问题：

1. **数据归属不清晰**：同一浏览器可能同时在 IndexedDB 和 SQLite 各有一份库，用户无法判断当前看到的是哪一份。
2. **双库分裂风险**：服务端短暂不可达或能力探测失败时，前端可能落到 IndexedDB，之后写入的数据与服务端工作区不一致。
3. **维护成本高**：导入、备份、版本、Agent 会话、标签、素材绑定等每条链路都要维护两套 Repository 行为与迁移测试。

产品方向已经明确：FlowLens 是**服务端维护工作流与素材的知识库/工作台**，浏览器只是客户端。因此决定彻底停用 IndexedDB。

---

## 2. 决策

1. **服务端 SQLite + 真实工作区目录是唯一存储后端。**
   - 工作流、素材、笔记、布局、版本、标签、Agent 会话全部由服务端维护。
   - 浏览器不持久化任何业务数据，只通过 `/api/v1/storage/*` 读写。

2. **删除浏览器 IndexedDB 运行时。**
   - 移除 `IndexedDbStorageRepository` 与 `src/lib/storage/idb/*`。
   - 移除 `VITE_STORAGE_DRIVER` 配置。
   - 移除 `auto / indexeddb / remote` 三态选择与浏览器回退逻辑。

3. **开发环境提供默认服务端工作区。**
   - `FLOWLENS_WORKSPACE_DIR` 为空时，服务端默认使用 `<cwd>/.flowlens-dev/workspace`（已在 `.gitignore` 中忽略）。
   - 生产部署应显式设置绝对路径，例如 `/data/flowlens-workspace`。

4. **服务端工作区不可用时，明确失败，不静默降级。**
   - `capabilities.storage.configured=false` 或能力探测失败时：
     - 前端仍只使用服务端 Repository；
     - 设置页与全局横幅明确提示“服务端存储不可用”；
     - 存储请求返回 503 时给出可操作的错误文案。

5. **不做 IndexedDB → SQLite 自动迁移。**
   - 旧版浏览器数据视为历史产物，不读取、不合并、不自动导入。
   - 如用户仍需保留旧数据：必须在旧版本中先“导出全量 JSON 备份”，再在新版本服务端工作区中导入。

---

## 3. 后果

### 正面

- 数据归属唯一：所有客户端看到同一份服务端工作区。
- 架构简化：只维护一个 Repository 实现与一套服务端契约。
- 备份/恢复路径唯一：全量 JSON 备份即可跨机器迁移。
- 服务端可以继续演进为多用户/权限/审计，而不会被浏览器本地库分裂。

### 代价

- **必须运行服务端**（Node 过渡后端或未来 Python FastAPI）；纯静态托管不再可用。
- 浏览器端不再有离线读写能力；服务端不可用时只能查看错误提示。
- 首次启动服务端工作区为空；原 IndexedDB 示例数据不会自动出现。
- 旧版 IndexedDB 用户需要手动导出迁移（官方不提供自动迁移器）。

---

## 4. 实现落点

| 位置 | 变更 |
| :--- | :--- |
| `src/lib/storage/index.ts` | 只保留 `RemoteSqliteStorageRepository`；`resolveServerStorageModeInfo` 只判断服务端健康状态 |
| `src/lib/storage/types.ts` | 删除 `StorageDriverMode` 与 IDB 分支；`ResolvedStorageMode` 仅为 `sqlite-workspace` |
| `src/lib/storage/indexedDbRepository.ts` | 删除 |
| `src/lib/storage/idb/*` | 删除 |
| `src/components/Settings/tabs/AssistantAndDataSettingsTabs.tsx` | 展示服务端 SQLite 状态、路径、可用性警告 |
| `src/components/Common/StorageModeBanner.tsx` | 服务端不可用/未配置时显示全局提示 |
| `src/components/Navigation/AppSidebar.tsx` | 常驻显示 `服务端 SQLite` / 存储异常 |
| `server/storage/workspaceRuntime.ts` | 空 env 默认 `.flowlens-dev/workspace` |
| `server/http/systemRouter.ts` | capabilities 始终返回 `mode=sqlite-workspace`，用 `configured` 表示可用性 |
| `.env.example` | 删除 `VITE_STORAGE_DRIVER`，说明服务端唯一存储 |
| `docs/SYSTEM_ARCHITECTURE_SPEC.md` | 更新架构图、契约与配置矩阵 |
| `docs/FLOW_REVIEW_AND_CLOSED_LOOP.md` | 增加本决策的备忘与验收更新 |

---

## 5. 非目标

- 不实现 IndexedDB 数据自动迁移；
- 不保留浏览器离线模式；
- 不在前端提供运行时存储后端切换；
- 不恢复浏览器示例数据自动播种（如未来需要，应在服务端初始化时以显式 seed 实现）。

---

## 6. 验收标准

1. 代码中不存在 `IndexedDbStorageRepository` 或 `src/lib/storage/idb/*` 的运行时引用。
2. 未设置 `FLOWLENS_WORKSPACE_DIR` 时，服务端自动创建 `.flowlens-dev/workspace`，前端可正常读写。
3. 设置无效工作区路径时，前端设置页与全局横幅显示“服务端存储不可用”，不会落到浏览器存储。
4. `VITE_STORAGE_DRIVER` 不再出现在代码与文档的配置矩阵中。
5. `npm run lint`、`npm test`、`npm run build`、production `npm start` 全部通过。
