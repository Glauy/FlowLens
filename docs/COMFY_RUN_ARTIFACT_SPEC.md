# ComfyUI Run Artifact 契约

## 目标

ComfyUI 的输出不止图片。运行结果必须统一表示为 **Run Artifact**，而不是把所有输出都当成 `SaveImage`。

```ts
type ComfyArtifactKind =
  | 'image'
  | 'video'
  | 'audio'
  | 'text'
  | 'latent'
  | 'file';

interface ComfyRunArtifact {
  nodeId: string;
  kind: ComfyArtifactKind;
  mimeType: string;
  filename: string;
  subfolder: string;
  storageType: 'output' | 'temp' | 'input';
  text?: string;
  size?: number;
  width?: number;
  height?: number;
  durationSec?: number;
  mode: 'sim' | 'live';
}
```

`kind` 和 `mimeType` 是必填语义；`image` 只是其中一种。

## 服务端输出归一化

`promptExecutor` / `wsBridge` 统一通过 `outputArtifactNormalizer.ts` 解析：

```text
images
gifs
videos
audio
text / texts / strings
files / file / attachments
latent
自定义节点返回的 filename 数组
```

规则：

- `gifs`、`videos` → `kind=video`
- `audio` → `kind=audio`
- `text` → 内联 `text`，`mimeType=text/plain`
- `latent` → `kind=latent`
- `images` → `kind=image`
- 未知数组 → 按扩展名和 key 推断
- 所有 descriptor 必须带 `nodeId`

## HTTP 契约

```http
GET /api/v1/comfyui/output-artifact?mode=live&kind=audio&filename=...
```

响应使用真实 `Content-Type`：

```text
image/png
image/gif
video/mp4
audio/wav
text/plain
application/json
application/octet-stream
```

`/output-image` 仅保留为兼容别名。

安全边界：

- MIME 白名单
- 禁止 SVG / HTML
- 图像 20MB，其他 artifact 64MB
- `X-Content-Type-Options: nosniff`
- 非内联类型使用 `Content-Disposition: attachment`

## 模拟输出

模拟不是“伪造一张图”，而是生成与真实输出同构的 artifact：

| 输出节点 | 模拟 artifact |
| :--- | :--- |
| SaveImage / PreviewImage | PNG |
| SaveAudio / PreviewAudio | WAV 提示音 |
| VHS_VideoCombine / AnimatedDiff | 动态 GIF 占位 |
| ShowText / SaveText | 文本摘要 |
| SaveLatent / PreviewLatent | JSON manifest |
| 未知输出节点 | JSON file manifest |

模拟视频使用动态 GIF，不伪造 MP4；UI 必须标记“模拟视频占位”。

## 前端展示

- 输出栏按 kind 渲染缩略图
- 节点预览按 kind 渲染图片、视频、音频、文本或文件卡
- 输出节点空状态为“运行后在此显示输出”，不再显示输入素材上传提示
- 模拟 artifact 标记“模拟占位 / 模拟音频占位 / 模拟视频占位”
- 真实 artifact 标记“最近运行”
- 归档时按 kind 映射到 `AssetRecord.type`

## 兼容与迁移

1. `CapturedComfyOutputAsset` 保留名称，新增 `kind/text/nodeId/mode`。
2. `output-image` 保留为兼容别名。
3. 新代码只使用 `output-artifact`。
4. 后续 Python FastAPI 网关必须实现同一 artifact 契约。
