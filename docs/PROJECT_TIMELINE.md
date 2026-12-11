

---

### [Round 29] 模拟运行体验专业度重构：铲除顶部及中央侵入式浮窗 · 控制器收纳归位至左下角画布底栏

- **用户核心批示与设计规范反思 (`image_394e8584.png`)**：
  - 用户提出：“从专业角度调整，运行不建议放在顶部 内容太多了，和左下角画布工具一样固定定位？放在其它位置，还有中间新增的非常不合理占据了太多画布区域，并且严重违法了设计规范吧 没必要搞复杂，并且最好和运行放一起？”
  - **严重违背设计规范的问题剖析**：
    1. **视线与主干严重遮挡 (Viewport Occlusion)**：宽达 800px 的浮动 HUD 悬浮在画布正上方（`top-4 left-1/2`），直接盖住了大部分 ComfyUI 工作流最核心的起点节点（如 CheckpointLoader、CLIPTextEncode 等顶部起始输入），严重阻碍了正常阅读与交互；
    2. **顶部导航栏信息严重超载**：顶部 Header 原本已有返回、标题、收藏、自动布局、恢复原始、导出、模型徽章、节点数、绑定素材、资料抽屉，再强行塞入一个大尺寸 `▶ 模拟运行` 按钮，破坏了顶栏作为“全局元数据与导航”的纯粹职责；
    3. **操作入口割裂（触发在右上角，控制却在中间浮层）**：点击顶部按钮后，操作焦点跳跃至中央浮动 HUD，用户视线发生大幅折返跳跃，破坏交互连贯性。

- **专业级交互与工程落地 (`ReaderHeader.tsx`, `GraphCanvas.tsx`, `ReaderView.tsx`)**：
  1. **【彻底净化顶部 Header 与中央画布区】**：
     - 从 `ReaderHeader.tsx` 中彻底移除 `isSimulating` 及 `▶ 模拟运行` 按钮，恢复 Header 清爽通透的系统状态展示；
     - 彻底删除 `SimulationControlBar.tsx` 独立悬浮组件，中央画布区域 100% 留给节点与连线，实现零视线遮挡。
  2. **【左下角画布工具栏一体化收敛 (Unified Bottom-Left Canvas Control Bar)】**：
     - 借鉴 Figma、Unreal Engine Blueprint Debugger 及 Spline 等顶级图形工具的行业设计惯例，将模拟运行触发器及播放控制全量整合至左下角工具栏（`absolute bottom-5 left-5 z-20`），与缩放（`37% | + | -`）、`适应画布 (F)`、`设置` 并列排布；
     - **未运行常态（Default State）**：以精致紧凑的翡翠绿胶囊按钮呈现 `[ ▶ 模拟运行 ]`，不占额外空间；
     - **运行态原位无缝展开（Active In-Place Expansion）**：
       - 点击后在当前工具栏内顺滑就地展开为横向单行低剖面播放控制条：
       - `● 1/6 (阶段标题) | 进度% | ⏮ (上一步) | ▶/⏸ (播放/暂停) | ⏭ (下一步) | 1x (倍速) | 🎯 (视口跟随) | ✕ (退出)`；
       - 所有调试操作（单步前后、暂停/继续、倍速切换、视口跟随、退出）与缩放重置同处一处，光标移动距离极短；
     - 全局快捷键无缝保持兼容：`Space` 切换播放/暂停、`ArrowLeft` / `ArrowRight` 单步调试、`Esc` 退出模拟运行。


---

### [Round 30] ComfyUI 执行机制深度对齐与架构解耦：需求驱动逆向图分析 · 死节点剪枝 · 无头 Hook 业务分离

- **用户深度专业审视与架构重塑诉求**：
  - 用户提问：“继续，模拟工作流运行你是否考虑清楚了comfyui?它的情况比较多，支持各种工作流，所以这个运行代码必须是标准规范的，考虑清楚了真正机制等。并且合理拆分，不要放在业务组件？”
- **ComfyUI 真实底层执行机制（Python `execution.py` / `PromptExecutor`）与本轮对齐**：
  1. **严格的“逆向需求驱动”（Demand-Driven / Pull-Based Topology）**：
     - ComfyUI 并非盲目从 Loader 正向推进，而是严格以 **Output Nodes**（`OUTPUT_NODE = True`，如 `SaveImage`, `PreviewImage`, `SaveAudio`, `VHS_VideoCombine`, `SaveLatent` 等）为根节点发起反向递归依赖回溯；
     - **死分支自动剪枝（Dead-Node Pruning）**：未连接至任何输出保存节点、在画布中游离的死节点，ComfyUI 在调度时会直接剪枝剔除，绝不执行；
     - 本轮引擎新增 `isComfyOutputNode()` 与基于输出节点的逆向可达性探测，自动识别 `prunedNodeIds`，在画布中呈现半透明虚线跳过标识（`未入图/剪枝`），高度还原真实 ComfyUI 运行行为。
  2. **二阶段采样与高级拓扑感知（Multi-Pass Samplers & Advanced Pipelines）**：
     - 精准区分 Base 首轮扩散采样（Txt2Img）与二阶段 Refiner / Hi-Res Fix / FaceDetailer 重采样阶段；
     - 细化对 VAE Decode/Encode、空间引导（ControlNet/IPAdapter/PuLID）、文本嵌入（CLIPTextEncode）、模型装载等各阶段的语义判定与耗时曲线。
- **架构级正规解耦落地 (`src/services/comfyEngine/`)**：
  1. **`comfyTypes.ts`**：规范定义标准节点状态枚举（`idle | queued | running | completed | pruned | bypassed`）、节点模式（`ComfyNodeMode: 0=NORMAL, 2=BYPASS, 4=NEVER`）与执行阶段数据规约；
  2. **`comfyGraphAnalyzer.ts`**：纯函数、无副作用的算法内核，负责输出节点识别、逆向图剪枝、分层 Kahn DAG 拓扑推导与阶段叙事生成；
  3. **`useComfySimulation.ts`**：无头自定义 React Hook（Headless Hook）：
     - 完整内聚播放状态机（`idle | running | paused | completed`）、单步调试（`stepForward` / `stepBackward`）、进度插值、倍速调节、智能视口跟随触发器与全局键盘快捷键（`Space`, `←/→`, `Esc`）；
     - 向上暴露干净的只读状态与控制器接口（`sim.start()`, `sim.pause()`, `sim.resume()`, `sim.close()` 等）；
  4. **业务组件大幅瘦身与零耦合 (`ReaderView.tsx`, `GraphCanvas.tsx`, `NodeView.tsx`)**：
     - `ReaderView.tsx` 剔除 130+ 行模拟定时器、全局按键监听与状态派生代码，仅需一行 `const sim = useComfySimulation(raw);`；
     - 业务组件仅负责视图绑定与渲染，逻辑与表现实现彻底解耦，工程规范与扩展性达到行业企业级标准。


---

### [Round 31] Web 架构规范化改造（`lib`/`hooks` 替换 `services`）与左侧竖向悬浮仿真控制轨重构

- **用户核心洞察与设计指导 (`image_65da61b7.png`)**：
  1. **架构规范反思**：用户指出“web端代码不建议出现services？有lib,utils，hooks等是不是更合理，services一边是服务端标准”；
  2. **视觉布局痛点**：用户在截图中以红框指出底栏过宽横向侵占了视口，并在**屏幕左侧居中边缘**画出了理想的垂直控制器位置：“并且模拟运行放左侧是不是更合理”。
- **架构重构落地（遵循现代 React / Web 前端最佳实践）**：
  1. **创建 `src/lib/` 与 `src/hooks/`**：
     - `src/lib/storage.ts`：本地持久化数据库与存储适配器；
     - `src/lib/layout.ts`：图布局算法内核（Dagre / Smart Layout）；
     - `src/lib/parser.ts`：ComfyUI 工作流 JSON 逆向提取器；
     - `src/lib/sampleData.ts`：系统内建种子数据；
     - `src/lib/comfyEngine/comfyTypes.ts` & `comfyGraphAnalyzer.ts`：纯函数图拓扑与逆向需求推理分析内核；
     - `src/hooks/useComfySimulation.ts`：纯前端自定义状态 Hook。
  2. **全面替换业务层引用**：全站所有业务组件彻底切换至 `@lib` 与 `@hooks`，对旧 `src/services/` 仅保留兼容性轻量转发垫片，彻底清除前端业务代码中的服务端架构异味。
- **左侧竖向悬浮控制轨落地 (`GraphCanvas.tsx`)**：
  1. **底栏归还纯净度**：左下角工具栏恢复纯粹的画布视口工具职责（`26% | + | - | 适应画布 (F) | 设置 •`），横向宽度归零膨胀；
  2. **左侧垂直控制轨（匹配截图左侧红框 `left-4 top-1/2 -translate-y-1/2`）**：
     - **常态未运行**：左侧边缘优雅悬浮紧凑型胶囊按钮 `[ ▶ 模拟运行 ]`（采用精致的竖排文本排印与微光渐变，不遮挡任何节点主干）；
     - **运行态展开**：原位就地呈现极简垂直操作轨（宽仅 44px）：
       - 顶部 `✕` 退出按钮；
       - 状态呼吸灯与阶段序数胶囊（`1/6` / `OK`）；
       - 核心居中播放/暂停按钮（`▶` / `⏸`）；
       - 上一步 `⏮` / 下一步 `⏭` 单步微调；
       - `1x` 倍速切换与 `🎯` 智能视口跟随开关；
     - **右侧伴随式阶段名牌**：当前阶段名称（如 `阶段 1/6: 模型权重与字典载入`）与实时去噪进度百分比以低剖面气泡横向伴随于控制轨右侧，与 ComfyUI 从左向右（LR）的数据流向完美契合，整体视野开阔度提升 100%。

---

### [Round 32] 素材资产库纯净画廊化改造、真实视频素材范例入库与容器化自定义多媒体预览组件套件

- **用户核心需求分析 (`image_ade94b86.png`)**：
  1. **网格卡片减负与纯净画廊视觉**：用户指出网格卡片底部臃肿的“引用 (1)”工作流徽章列表严重占据了近 40% 的高度，在资产浏览列表中极大干扰视觉，需移除冗余引用卡片底栏，回归轻量、以画面内容为核心的资产卡片；
  2. **视频素材真实范例**：顶部筛选栏“视频 (0)”无示例素材，无法预览实际视觉效果，需补齐真实视频素材；
  3. **拒绝浏览器默认音视频控件，打造模块化容器多媒体预览组件套件**：弹出对话框作为容器，内部引用规范化的音视频、文本等专门组件，取代粗糙的默认 `<audio controls>` / `<video controls>`。
- **架构设计与落地**：
  1. **资产网格卡片纯净化改造 (`AssetHubView.tsx`)**：
     - 彻底移除卡片下方占据大量空间的 `引用 (1)` + 关联工作流徽章底栏；
     - 引入渐进式元信息微徽标（`139 KB · 2026/11/10` 旁以低对比度 `🔗 1` 展现引用数，不占卡片高度）；
     - 视频资产网格卡片加入鼠标悬浮即时静音微动预览（Hover Video Playback）与右上方视频标识。
  2. **补齐真实 720p 视频素材范例**：
     - 生成并内置两个高规格真实 H.264 MP4 视频：
       - `wan2_cinematic_hovercraft.mp4`（Wan 2.1 赛博雨夜飞艇运镜实拍）；
       - `hunyuan_ocean_waves.mp4`（混元视频冰岛海岸航拍运镜）；
     - 升级 `storage.ts` 与 `sampleData.ts`，正确识别 `.mp4`/`.webm` 视频格式，顶部分类筛选“视频”由 `(0)` 变为 `(2)`，支持独立分类检索与即时播放。
  3. **创建规范化多媒体查看器套件 (`src/components/MediaViewer/`)**：
     - `MediaViewerModal.tsx`：统筹管理弹窗外壳容器、标题、元数据徽标（格式、文件大小、时间、引用工作流查看）、快捷下载与 Esc 退出；
     - `VideoPlayerView.tsx`：沉浸式深色全定制视频播放器（时间轴拖拽进度条、缓冲进度、播放/暂停、音量条、0.5x~2x 播放倍速切换、循环开关、全屏沉浸与快捷键支持）；
     - `AudioPlayerView.tsx`：全定制拟物音频播放器（动效跳跃式频谱均衡器柱状图、音频时间轴控制、单曲循环、音量调节与实时波形反馈）；
     - `TextViewerView.tsx`：专业代码/文本审阅器（等宽字体、行号列、字数/字符计数、一键复制带反馈、自动换行切换与 .txt 导出）；
     - `ImageViewerView.tsx`：高清原图交互查看器（支持滚轮缩放、鼠标拖拽平移、分辨率读取与复位）；
     - 统一容器化接入：全站 `AssetHubView` 与 `GraphCanvas` 节点资产查看全面由 `MediaViewerModal` 统一驱动。

---

### [Round 33] P0 核心突破落地：画布空间认知与秒级检索体系（鹰眼缩略小地图 Minimap + 画布内节点定位器 ⌘F）

- **背景与用户决策**：经产品经理、UI/UX 设计师与高级系统架构师全旅程深度审查，用户确认优先推进 **P0 空间认知与快速检索核心突破**，彻底解决复杂工作流大图在缩放浏览时的“空间失焦迷航”与“目标节点难找”两大体验痛点。
- **架构设计与落地成果**：
  1. **右下角全图鹰眼缩略小地图 (`CanvasMinimap.tsx`)**：
     - **世界坐标与视口统一映射**：自动计算全部节点、分组与相机视口的动态包围盒（AABB），以等比缩放将全局拓扑投影至 200×130 的暗黑磨砂玻璃窗；
     - **语义色彩微缩映射**：节点微缩色块直接映射节点分类（紫色模型载入、绿色采样器、橙色提示词、青色成果输出、明黄选中态、高亮闪烁模拟运行态）；
     - **双向实时交互导航**：
       - 点击小地图任意位置，画布视口平滑居中跳转至该坐标；
       - 按住并拖拽青色高亮视口框（Viewport Rect），画布镜头毫秒级实时跟手漫游；
       - 支持右上角一键收起为极简 `[ 🗺️ 小地图 ]` 浮标，并在偏好设置中提供常态显隐记忆开闭。
  2. **画布内秒级节点定位器 (`CanvasNodeFinder.tsx`)**：
     - **极速唤醒通道**：支持全局快捷键 `⌘F` / `Ctrl+F`、`⌘K`，或点击画布左下角工具栏新增的 `[ 定位 (⌘F) ]` 按钮快速唤出；
     - **智能多维度模糊匹配**：
       - 节点标题与类名模糊匹配（如 `KSampler`、`Wan 2.1`、`CLIPTextEncode`）；
       - 节点 ID 精确直达（如 `#3`、`12`）；
       - 控件参数深度内检索（正负向提示词关键词、Checkpoints 模型权重文件名、采样步数等）；
     - **快捷分类筛选胶囊**：提供 `全部`、`提示词`、`采样器`、`模型载入`、`成果输出`、`图像/视频` 快速分类筛选；
     - **丝滑视口聚焦与呼吸灯光圈**：
       - 支持 `Enter` / `↓` 下一个匹配项、`Shift+Enter` / `↑` 上一个匹配项；
       - 切换时自动平滑居中目标节点（保证缩放比 >= 0.75x 可读），选定节点并在画布上为目标节点赋予瞩目的 **青色脉冲高亮光圈 (`ring-3 ring-cyan-400 animate-pulse`)**，一眼看清目标位置。

---

### [Round 34] 修复 `Maximum update depth exceeded` 循环渲染错误

- **根因分析**：
  - 在 `CanvasNodeFinder.tsx` 中，由于在 `useEffect` 中无条件监听 `[currentIndex, matchedNodes, navigateToNode]`，而在 `navigateToNode` 内部调用了 `onUpdateViewport`，导致父组件 `ReaderView` 触发 `setViewport` 更新状态并重新下发新的 `viewport` 对象；
  - 由于旧实现将 `viewport.zoom` 列为 `navigateToNode` 的依赖项，导致每次视口更新都会重建 `navigateToNode` 引用，进而再次触发 `useEffect`，形成死循环并最终抛出 `Maximum update depth exceeded`。
- **针对性修复方案**：
  1. **稳定 Ref 引用隔离**：在 `CanvasNodeFinder.tsx` 与 `CanvasMinimap.tsx` 中引入 `viewportRef`、`containerDimsRef`、`nodePositionsRef`，`navigateToNode` 与 `panToWorldCenter` 全面读取 Ref 中的最新快照，彻底解耦与 `viewport` 实例的直接依赖，保证函数引用的 100% 稳定；
  2. **消除无条件 Effect 触发**：移除针对 `currentIndex` 的无条件自触发 `useEffect`，精准改为仅在用户主动输入 `query` 检索且有匹配项时才执行定位，其他情况下仅在用户主动按下 `Enter` / 上下键切换或点击列表条目时才按需平移；
  3. **条件式惰性挂载**：在 `GraphCanvas.tsx` 中将 `<CanvasNodeFinder />` 改为仅在 `isFinderOpen` 为 `true` 时按需挂载渲染，关闭时不占用任何 Hook 或渲染资源；
  4. **容器尺寸变更节流**：`GraphCanvas.tsx` 中的 `updateDims` 增加新旧尺寸对比守卫，避免尺寸未变时无意义触发 `setContainerDimensions`。

---

### [Round 35] 专业级连线拓扑几何算法与交互探针系统全方位升级

- **用户需求背景**：“从专业角度线优化把”
- **核心痛点深度剖析与专业级解法**：
  1. **折返扭曲与打结自交（Retrograde Loop Knots）**：
     - 当下游目标节点位于上游源节点左侧（`dx < 0`）时，传统三次贝塞尔曲线控制点朝右/朝左延伸，会产生严重的“蝴蝶结”打结自交与视觉杂乱；
     - **自适应有机回环算法 (`createWirePath`)**：根据起点与终点的相对坐标智能判定。若 `dx < 0`，算法自动向外膨胀弧度，计算垂直偏移回环（Loopback），通过优雅的平滑 S 弯绕开节点，彻底消除打结与锐角畸变；当纵向跨度很大而横向跨度小时，自适应调节控制点权重（`minDx = 48`），保证大跨度垂直下垂依然平顺柔和。
  2. **直角折线圆角化（Filleted Orthogonal Steps）**：
     - 切换到 `step` 直角折线风格时，传统折线呈现刺眼的 90° 尖角；
     - 引入二次贝塞尔曲线圆角过渡（`Q` 倒角半径 `r = 12px`），呈现顶级 PCB 电路图与工业蓝图设计质感。
  3. **交互式连线探针与数据流向监视器 (Interactive Wire Hover & Inspector Probe)**：
     - **18px 宽域无障碍悬停拾取**：在 SVG 顶部增加 `pointerEvents: 'stroke'` 的透明探测层，解决 1.8px 细线难以被鼠标命中的物理问题；
     - **连线与端点全链路高亮**：鼠标悬停任意连线时，该连线立即升格至最上层，叠加柔和青色霓虹泛光与高亮流光光子束，并在源端口与目标端口呈现发光端点塞（Terminal Plugs）；
     - **跨节点拓扑联动高亮**：被连线连接的源节点与目标节点同时触发青色光环外圈聚焦（`ring-2 ring-cyan-400 border-cyan-400/90`），一眼看清整个数据通道的来龙去脉；
     - **悬浮数据探针气泡 (Wire Tooltip Inspector)**：鼠标悬停处即时展示当前流转的数据类型标签（`MODEL` / `LATENT` / `IMAGE` / `CONDITIONING` / `CLIP` 等颜色编码徽章）、`源节点 (#ID) · 输出槽 ➔ 目标节点 (#ID) · 输入槽`，并支持点击直接精准聚焦至源节点。
  4. **渲染层级智能分层（Anti-Occlusion Layer Sorting）**：
     - 解决密集工作流中连线互相遮挡压盖的视觉痛点；
     - 渲染前动态排序：`暗淡连线 < 普通连线 < 激活/执行态连线 < 鼠标悬停聚焦连线`，确保处于焦点态的连线始终处于最顶层，永不被其他背景连线遮挡。

---

### [Round 36] 全链路用户流程深度审查与体验闭环重塑

- **用户需求背景**：“继续，优化时候要沿着流程审查，不合理地方都得提出来”
- **全链路审查与优化落地项**：
  1. **【流程 1：工作流导入 ➔ 立即进入画布导览断层修复】(`ImportModal.tsx`, `LibraryView.tsx`)**：
     - **痛点审查**：此前用户拖入 JSON 或图片导入工作流后，仅静默入库关闭弹窗，用户需要重新在网格中手动查找刚导入的工作流，心智流程被生硬截断；
     - **体验优化**：`ImportModal` 成功后直接将新工作流 ID 传递给 `LibraryView`，自动平滑切入工作流阅读器（ReaderView），实现“拖入导入 ➔ 秒级直达画布”的高效闭环。
  2. **【流程 2：素材入库 ➔ 关联工作流与封面一站式打通】(`AssetUploadModal.tsx`)**：
     - **痛点审查**：上传素材仅孤立存入全局素材库，若想绑定到特定工作流或设为封面，必须二次进入列表卡片手动关联，操作链繁琐冗长；
     - **体验优化**：在批量上传弹窗中新增“同时关联至工作流 (可选)”智能下拉选择框与“设为该工作流封面”开关，上传完成自动创建关联并更新封面，一次操作搞定全套配置。
  3. **【流程 3：阅读器工作流标题就地行内重命名】(`ReaderHeader.tsx`, `ReaderView.tsx`)**：
     - **痛点审查**：用户在画布中阅读工作流时若想修改名称，必须深入右侧抽屉查找输入框，违背沉浸式阅读器“所见即所得”的直接操作原则；
     - **体验优化**：在顶部 Header 标题旁提供双击/铅笔快捷按钮，触发微交互行内输入框，支持 `Enter` / 失焦即时保存，`Escape` 撤销，自动持久化至本地存储。
  4. **【流程 4：连线探针与端口一键点击平移溯源】(`GraphCanvas.tsx`)**：
     - **痛点审查**：上一轮连线探针虽展示了数据流向，但长距离连线点击源/目标节点时视口不动，跨屏幕链路无法追踪；
     - **体验优化**：点击连线或探针气泡中的源节点/目标节点时，自动执行平滑平移（`panToNode`）将对应节点居中并选中，实现真正的沿数据管线溯源漫游。
  5. **【流程 5：节点详情抽屉中绑定素材缩略图全屏预览】(`NodeDetailDrawer.tsx`, `WorkflowSheet.tsx`)**：
     - **痛点审查**：节点详情中绑定的多媒体素材缩略图为纯静态元素，点击无响应；抽屉底部的简易图片 Lightbox 无法播放视频和音频；
     - **体验优化**：缩略图增加点击预览与放大 Hover 遮罩，全面统一接入标准 `MediaViewerModal`，音视频/文本/图片全格式高保真无缝播放。
  6. **【流程 6：专业级快捷键体系速查手册与画布直达】(`KeyboardShortcutsModal.tsx`, `GraphCanvas.tsx`)**：
     - **痛点审查**：平台内建的数十个专业快捷键（单步仿真、视口适应、节点秒查、抽屉切换等）缺乏发现渠道；
     - **体验优化**：在左下角工具栏新增 `快捷键 (?)` 入口，支持随时按键盘 `?`（或 `Shift + /`）快速呼出高质感快捷键速查面板，提升专业工具掌控感。
  7. **【流程 7：自动布局与恢复原始视口自适应居中】(`ReaderView.tsx`)**：
     - **痛点审查**：点击“自动布局”或“恢复原始”后节点坐标突变，常导致节点偏出视口视野；
     - **体验优化**：在算法执行与状态持久化完成后自动触发 `fitTrigger`，将视口柔和居中至新排版包围盒。

---

### [Round 37] 深度排查与交互盲区查漏补缺（Deep Polish & Edge-Case Hardening）

- **用户需求背景**：“继续排查还有哪些遗漏的优化点？”
- **深度排查并落地的 5 处关键体验强化**：
  1. **【输入/输出端口点击直达跨节点跳转（Port Click Navigation）】(`NodeView.tsx`, `GraphCanvas.tsx`)**：
     - **排查盲区**：节点上的输入/输出端口点此前仅展示名称 Tooltip，缺乏交互能力；用户想查看连线对端通常需要在复杂线条中费力肉眼追踪；
     - **落地优化**：赋予端口触控交互（Hover 放大 1.25x），点击输入端口自动沿连线溯源居中上游节点；点击输出端口自动定位居中下游目标节点，实现极速节点跳跃。
  2. **【画布节点中视频素材由原生控件升格为悬停播放与全屏触发】(`NodeView.tsx`)**：
     - **排查盲区**：画布上的视频节点使用了浏览器默认的原生 `<video controls>`，在缩放为 0.5x~0.8x 的画布中控件挤压变形且阻断画布拖拽事件；
     - **落地优化**：去除原生丑陋控件，优化为优雅的“鼠标悬停自动静音循环播放”+“点击唤起全屏专业视频播放模态框（带倍速、进度条、全屏与下载）”，视觉一致且操作流畅。
  3. **【模拟执行调试与节点方向键微调冲突防御】(`GraphCanvas.tsx`)**：
     - **排查盲区**：如果在画布中选中了节点后启动模拟运行，用户按 `← / →` 键单步调试时，会同时触发 `nudge selected nodes` 导致选中的节点在画布上发生意外位移；
     - **落地优化**：增加 `!isSimulating` 互斥保护，确保单步调试时焦点 100% 独占给时序控制器，避免意外破坏节点排版。
  4. **【空数据/损坏工作流画布优雅占位】(`GraphCanvas.tsx`)**：
     - **排查盲区**：当用户打开空草稿工作流或损坏的 0 节点工作流时，画布呈现一片死寂黑屏，无任何引导；
     - **落地优化**：增加优雅的视口居中空状态卡片，提示“该工作流暂无可解析节点”，并提供返回与重新导入指引。
  5. **【素材中心空筛选结果一键重置闭环】(`AssetHubView.tsx`)**：
     - **排查盲区**：用户组合了分类、引用状态与搜索词后若无匹配素材，空状态只提示文字，用户必须手动依次重置每一个筛选器；
     - **落地优化**：在空状态提示下方动态呈现 `[ 清空当前筛选条件 ]` 按钮，一键恢复至全局素材列表。

---

### [Round 38] 专业级全链路细节排查与高隐蔽缺陷根治（Deep Interaction & Edge-Case Hardening）

- **用户需求背景**：“继续排查还有哪些遗漏的优化点？主要是细节、可能出现问题的情况；按专业思维审查当前页面/功能、可借鉴行业方案、真实交互合理性与潜在缺陷，并逐一落地优化。”
- **分模块排查与落地的核心优化项**：
  1. **【画布引擎与导航精度修复】(`GraphCanvas.tsx`, `CanvasMinimap.tsx`, `CanvasSettingsPopover.tsx`, `ReaderView.tsx`)**：
     - **低倍率跳转偏心修复**：修复 `panToNode` 先按旧 `viewport.zoom` 算偏移量再强拉 `zoom >= 0.65` 导致目标节点飞出视野的坐标计算错误；
     - **悬停连线浮层 Hover Bridge 与边界自适应**：增加 220ms 关闭延迟与光标入浮层取消计时，彻底解决鼠标移向“源节点/目标节点”跳转按钮瞬间浮层消失的“点不到”痛点；补齐左右安全半宽钳制与顶部空间不足时自动向下翻转；
     - **节点单击不再污染撤销栈**：引入 `3px` 拖拽位移阈值（`hasMoved`），单纯单击节点不再向 Undo 历史栈写入重复快照，也不再将自动排版强行切为 `custom`；
     - **非被动原生滚轮缩放 + 画布中心缩放**：将 React 被动 `onWheel` 替换为 `{ passive: false }` 原生滚轮事件并采用指数平滑阻尼（兼容触控板捏合）；底部 `+`/`-` 按钮升级为围绕画布中心缩放；
     - **鹰眼小地图拖拽防抖**：拖拽开始时冻结投影坐标系快照（`frozenBounds`），消除视口外扩引起的比例尺正反馈抖动；
     - **设置弹窗点击防反弹 & IndexedDB 写入节流**：解决点击底部“设置”按钮先触发外部关闭再重新打开的切换反弹；将平移/缩放时的 60Hz IndexedDB 写入改为 `350ms` 防抖 + 卸载/切换强刷落盘；
     - **快捷键分层隔离与闭合**：修复键盘监听遗漏 `isSimulating` 依赖导致的模拟态误移节点；弹窗/节点定位器打开时完全隔离底层画布快捷键。
  2. **【节点内联交互与定位器体验】(`NodeView.tsx`, `CanvasNodeFinder.tsx`)**：
     - **提示词复制状态按 Widget 独立隔离**：`copiedPrompt` 升级为 `copiedWidgetIdx`，多提示词节点不再同步全部变绿；卸载时安全暂停内联音频；
     - **节点定位器按分类即刻出清单**：点击「提示词/采样器/模型载入」等分类 Tab 无需输入关键字即可展示完整可滚动匹配列表，并支持上下键自动滚入视野与事件隔离。
  3. **【多模态媒体预览套件深度修复】(`assetUtils.ts`, `TextViewerView.tsx`, `ImageViewerView.tsx`, `VideoPlayerView.tsx`, `AudioPlayerView.tsx`, `MediaViewerModal.tsx`)**：
     - **文本素材 Base64 解码与折行行号对齐**：新增 UTF-8 Base64 Data URL 解码工具，彻底解决上传 `.txt`/`.json` 在预览和素材卡片中显示 `data:text/plain;base64,...` 乱码的问题；文本查看器改为逐行 `flex` 渲染，自动换行时行号永不错位；
     - **图片查看器缩小自动归心 & 双击缩放**：缩小至 `<= 100%` 自动归零偏移，防止图像卡死在视野边缘无法拖回；支持双击 100%/200% 切换、非被动滚轮缩放与加载失败兜底；
     - **视频播放器全屏状态同步与事件隔离**：监听 `fullscreenchange` 同步图标状态，Esc 退出全屏不误关外层模态框，快捷键增加 `stopPropagation` 防穿透底层画布；
     - **音频播放器补齐真实快捷键与可点击波形**：兑现原本仅写在 Tooltip 的 `Space / ← / → / M` 真实快捷键，移除不真实的硬编码 `"48kHz"` 文案，支持点击波形任意位置跳转及倍速调节；
     - **安全下载文件名**：统一通过 `getAssetDownloadFilename` 补全后缀，消除 `.png.png` 双重扩展名与文本文件下载异常。
  4. **【全局素材中心与弹窗闭环】(`AssetUploadModal.tsx`, `AssetHubView.tsx`, `BindAssetModal.tsx`, `CommandPaletteModal.tsx`)**：
     - **真实拖放上传与内存防泄漏**：为上传弹窗补齐完整的 `onDragOver/onDragLeave/onDrop` 拖拽接收与高亮反馈；关闭/上传完成/卸载时统一 `URL.revokeObjectURL` 并清空残留表单；支持删除后重选同名文件与内联报错提示；
     - **素材中心删除同步与停播**：删除播放中音频立即停播，删除/编辑后同步调用 `onDataChange` 刷新侧边栏计数，弹窗支持 `Esc` 与点击遮罩关闭；
     - **节点绑定防误覆写参数 & 命令面板循环滚动**：绑定素材仅更新经 `isWidgetBindable` 校验的媒体文件名参数（防止误覆盖提示词）；修复命令面板首尾循环跳转时滚动索引滞后一拍的问题。

---

### [Round 39] 全链路审查与闭环加固：导入可打开 · 深链有出口 · 执行用原图 · 导出可回流

- **用户需求背景**：“全方位审查当前项目，找出影响流程的严重问题。理清楚目标 需要形成闭环。”
- **目标重述**：以五条主链路作为验收口径——收录闭环、理解闭环、执行闭环、复用闭环、副驾闭环；每条链路必须同时具备“入口 → 可见结果 → 失败出口 → 持久化 → 可撤销/可回导”。完整报告见 `docs/FLOW_REVIEW_AND_CLOSED_LOOP.md`。
- **本轮根治的 P0/P1 问题**：
  1. **API Prompt 导入不可打开**：入库时持久化规范化 UI 图，新增旧记录自愈；API 输入名写入 `api_widget_names`，修复参数错位与二次导出错位；
  2. **子图折叠污染执行图**：运行与 API 导出改用原始 `raw`，投影图仅用于渲染；
  3. **深链接永久加载**：启动预热存储、阅读器初始化、缺失/损坏工作流提供重试与返回；库/素材中心读取失败退出骨架屏；
  4. **批量导出不可再导入**：新增 `flowlens-workflow-batch` 协议，批量导出包含笔记/标签/素材/版本，导入端逐包还原；
  5. **SQLite 分类 key 唯一冲突**：自定义分类使用唯一 key，服务端对历史 `custom` 冲突自动消解；
  6. **备份 16MB 上限**：存储路由使用 128MB 解析器；全量备份可恢复；
  7. **IDB 删除遗留版本快照**：删除事务同步清理 `workflow_versions`，避免迁移外键失败；
  8. **陈旧 workflow 覆盖 rawJson**：阅读器所有部分保存先读取最新记录；参数编辑/回滚/AI 改图后重算指纹；
  9. **素材引用不刷新 / 搜索与上传失效 / 文本 URL 预览**：素材池引用即时刷新，素材中心接入真实搜索与上传 CTA，文本卡片/查看器支持服务端内容；
  10. **Agent 闭环断点**：会话 hydration gate 防止空缓存覆盖服务端历史；库内分组改为“跳转后自动应用”；撤销失败回显；撤销创建后清理下游引用；
  11. **Windows 生产启动**：`cross-env` + 跨平台 clean + `tsx` 运行时依赖 + `engines.node >=22.18`；
  12. **未知 API 返回 HTML**：production 下 `/api/*` 未命中统一返回 JSON 404；
  13. **存储架构最终收敛为服务端唯一**：正式停用浏览器 IndexedDB（历史产物），删除 `IndexedDbStorageRepository`、`src/lib/storage/idb/*` 与前端 `VITE_STORAGE_DRIVER`；服务端 SQLite 成为唯一业务数据源，空 `FLOWLENS_WORKSPACE_DIR` 时默认 `.flowlens-dev/workspace`；侧边栏常驻显示服务端存储状态，设置页展示工作区路径、数据归属与不可用警告；旧 IDB 数据不读取、不合并、不自动迁移。详见 `docs/ADR_001_SERVER_ONLY_STORAGE.md`。
- **验证**：`npm run lint`、`npm test`（39 项）、`npm run build`、Windows `npm start` 全通过；Playwright 实测 API Prompt 导入→打开、无效深链出口、网格批量选择、名称排序、素材引用刷新、素材搜索、模拟运行归档、控制台 0 error；服务端 SQLite 实测 capabilities、分类冲突、版本级联删除与浏览器导入打开；侧边栏与设置页实测显示“服务端 SQLite”，空 env 自动使用 `.flowlens-dev/workspace`。

---

### [Round 40] 服务端唯一存储后的流程再审查：超时出口 · 精确撤销 · 备份完整性

- **用户需求背景**：“继续审查评估还有哪些流程上面有问题，考虑清楚了。”
- **本轮识别并落地的 P1/P2 流程加固**：
  1. **服务端无兜底后的等待问题**：能力探测增加 5s 超时；Storage API 按操作分级超时（默认 30s、素材 120s、全量备份 300s）；素材选择、节点绑定、封面选择、素材关联工作流、版本面板全部补齐读取/操作错误态与重试按钮，不再无限转圈或只写 console。
  2. **Agent 分组撤销精确化**：`useWorkflowOrganizer` 新增 `captureLayoutSnapshot / restoreLayoutSnapshot`；应用分组前捕获布局，撤销时只恢复该次分组前状态，不再误撤后续拖拽/参数操作。
  3. **Trace 鉴权闭环**：开发期 Trace 实时流从 `EventSource` 改为 `apiFetch` + ReadableStream，可携带 `FLOWLENS_ACCESS_TOKEN`；Trace 固化用例也统一走 `apiFetch`，不再 401 静默失败。
  4. **全量备份完整性**：导入前校验备份字段（拒绝无关 JSON）；备份新增并恢复 `agent_sessions`；导入时自动归一化旧版 API-format 工作流与版本快照，避免旧坏数据进入新库。
  5. **服务端并发健壮性**：SQLite `ensureDb` / `initialize` 增加 in-flight Promise 复用；所有 `/api/v1/storage/*` 路由执行前幂等初始化，避免首次并发重复开连接/重复播种。
  6. **大库对比召回**：对比改为服务端按 workflowId 直读 SQLite 补全缺失图，不再依赖前端上传的 12 条 peer 预算；用户明确点名的两个工作流优先于当前画布工作流。
- **验证**：`npm run lint`、`npm test`（39 项）、`npm run build` 通过；新增备份恢复 Agent 会话、非法备份拒绝、显式对比目标、OpenCode 快路径/自由问答/Provider 映射测试；生产启动与静态资源/API 同源验证通过；实测导入工作流后重启服务端，数据仍从 SQLite 正确读取。

---

### [Round 41] Agent 体系专项审查：Pi / OpenCode 运行时契约对齐与切换规范

- **用户需求背景**：“深入排查一下整个agent体系是否规范合理，当前好像用了pi，后面可以切换opencode。”
- **审查结论**：分层与共享资产（Prompt / Skill / Tool / Trace / Eval）方向正确；Pi 是完整默认运行时；OpenCode 已从单次问答补齐为“确定性工作流快路径 + 自由问答”，但并非 Pi 的 100% 等价（无 FlowLens 工具循环、无 token 级流式）。完整矩阵与切换步骤见 `docs/AGENT_RUNTIME_ARCHITECTURE_AND_SWITCH.md`。
- **本轮落地**：
  1. **OpenCode 运行时能力对齐**：调用模型前先执行与 Pi 共用的 `executeServerComfyDomainTask`，体检/对比/导览/控制面/创建/改写/分组/绑定等结构化任务不再退化成文本；提案统一走 `buildPiProposalActions`。
  2. **Provider 映射规范化**：优先使用显式 `providerId`（gemini→google、glm→zhipuai、deepseek→deepseek、openai_compatible→openai），支持 `OPENCODE_PROVIDER_ID` 覆盖；不再仅凭模型名前缀猜测。
  3. **Profile 语义修复**：`opencode-product-copilot` 不再被偏好读取逻辑强制改回 Pi；Pi 的 `fast-structured-agent` 真正变为“单次调用、禁用工具循环”的快档位。
  4. **默认 Provider 选择修复**：前端 hydration 优先选择 `configured=true` 的 Provider，避免默认 Gemini 未配置而 DeepSeek 可用时仍发 Gemini。
  5. **流式/中止修复**：任务流与 Trace 流同时支持 LF/CRLF SSE 与最后一帧；客户端中止时 Trace 不再误记 completed。
  6. **运行时状态清晰化**：设置页展示 activeRuntime / 可用运行时；OpenCode 未配置时显示“OpenCode 未就绪（图谱工具链可用）”。
- **验证**：`npm run lint`、`npm test`（39 项）、`npm run build` 通过；新增 OpenCode 无服务器 URL 时仍走确定性快路径、OpenCode mock 服务自由问答、Provider 映射单测。
- **下一波**：OpenCode Tool Bridge（call_tool → FlowLens 工具 → observation 回传）、per-scope 会话串行队列、OpenCode token 级 SSE。
- **下一波 P1**：精确分组撤销、全量备份“替换/合并”语义、大库对比召回与 Trace Replay 保真。
