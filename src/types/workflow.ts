/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ComfyNodeInput {
  name: string;
  type: string;
  link: number | null;
  label?: string;
  slot_index?: number;
}

export interface ComfyNodeOutput {
  name: string;
  type: string;
  links: number[] | null;
  slot_index: number;
  label?: string;
}

export interface ComfyNode {
  id: number | string;
  type: string;
  pos: [number, number];
  size: [number, number] | { 0: number; 1: number };
  flags?: Record<string, unknown>;
  order?: number;
  mode?: number;
  inputs?: ComfyNodeInput[];
  outputs?: ComfyNodeOutput[];
  properties?: Record<string, unknown>;
  widgets_values?: (string | number | boolean | Record<string, unknown> | null)[];
  /** Exact API-prompt input names aligned with widgets_values (set for API-format imports). */
  api_widget_names?: string[];
  title?: string;
  color?: string;
  bgcolor?: string;
}

// ComfyUI Link format: [id, origin_id, origin_slot, target_id, target_slot, type]
export type ComfyLink = [number, number | string, number, number | string, number, string];

export interface ComfyGroup {
  id?: string | number;
  title: string;
  bounding: [number, number, number, number]; // [x, y, width, height]
  color?: string;
  font_size?: number;
}

export interface ComfyNativeSubgraph {
  id: string;
  name?: string;
  nodes?: ComfyNode[];
  links?: ComfyLink[];
  groups?: ComfyGroup[];
  inputs?: ComfyNodeInput[];
  outputs?: ComfyNodeOutput[];
}

export interface ComfyWorkflowRaw {
  last_node_id?: number;
  last_link_id?: number;
  nodes: ComfyNode[];
  links: ComfyLink[];
  groups?: ComfyGroup[];
  definitions?: {
    subgraphs?: ComfyNativeSubgraph[];
  };
  config?: Record<string, unknown>;
  extra?: Record<string, unknown>;
  version?: number;
}

export function getNodeDimensions(node: ComfyNode): [number, number] {
  if (Array.isArray(node.size)) {
    return [Math.max(160, node.size[0] || 220), Math.max(80, node.size[1] || 120)];
  } else if (node.size && typeof node.size === 'object') {
    const s = node.size as { 0: number; 1: number };
    return [Math.max(160, s[0] || 220), Math.max(80, s[1] || 120)];
  }
  return [220, 120];
}

export interface ExtractedMeta {
  checkpoints: string[];
  loras: string[];
  controlnets: string[];
  samplers: string[];
  vaes: string[];
  upscalers: string[];
  customNodeTypes: string[];
  hasInpaint: boolean;
  hasVideo: boolean;
  hasFaceRestore: boolean;
  hasAudio?: boolean;
  hasTTS?: boolean;
  hasMusic?: boolean;
  quantization?: string; // e.g. "INT8", "FP8", "GGUF Q4_K_M"
  modelVersion?: string; // e.g. "2.1", "Schnell", "Dev", "Turbo"
}

export type WorkflowPreviewMode = 'inherit' | 'cover' | 'topology';

export interface WorkflowRecord {
  id: string;
  name: string;
  description: string;
  source?: string;
  createdAt: number;
  updatedAt: number;
  isFavorite: boolean;
  fingerprint: string;
  nodeCount: number;
  linkCount: number;
  modelInfo: string; // e.g. "SDXL", "Flux.1", "Qwen Image"
  coverAssetId?: string; // Dedicated Cover Image reference from Asset Pool
  previewMode?: WorkflowPreviewMode; // Optional per-workflow display override ('inherit' follows global setting)
  extractedMeta: ExtractedMeta;
  rawJson: string; // Immutable original JSON
}

export interface ComfyWorkflowTopologyDigestNode {
  id: number | string;
  type: string;
  title?: string;
  pos: [number, number];
  size: [number, number] | { 0: number; 1: number };
}

export interface ComfyWorkflowTopologyDigest {
  nodes: ComfyWorkflowTopologyDigestNode[];
  links: ComfyLink[];
  groups?: ComfyGroup[];
}

export type WorkflowSummaryRecord = Omit<WorkflowRecord, 'rawJson'> & {
  rawJson?: string;
  topologyDigest?: ComfyWorkflowTopologyDigest;
};

export type AssetSummaryRecord = Omit<AssetRecord, 'dataUrl'> & {
  dataUrl?: string;
  hasInlineData?: boolean;
};

export type TagDimension =
  | 'model' // 模型 / 架构
  | 'type' // 工作流类型
  | 'task' // 任务 / 功能
  | 'scenario' // 应用场景
  | 'technique' // 技术 / 方法
  | 'custom' // 自定义标签（旧数据兼容）
  | `custom_${string}`; // 每个自定义标签维度唯一 key（SQLite UNIQUE 约束）

export interface TagCategory {
  id: string;
  key: TagDimension;
  name: string;
  description: string;
  color: string;
  isSystem: boolean;
  order?: number; // Sorting priority (1, 2, 3...)
  icon?: string; // Icon identifier for visual elegance
}

export interface Tag {
  id: string;
  categoryId: string; // maps to TagCategory.id
  name: string;
  color?: string;
  isAutoDetected?: boolean; // system auto-detected flag (never overwrites user tags)
  isFeatured?: boolean; // Featured high-frequency tag to display in primary view
  description?: string; // Tooltip or context note
}

export interface WorkflowTagRecord {
  workflowId: string;
  tagId: string;
  isAutoDetected: boolean;
}

export type AssetType =
  | 'cover' // 独立封面
  | 'showcase' // 效果示例
  | 'input' // 输入图片
  | 'reference' // 参考图片
  | 'output' // 生成结果
  | 'comparison' // 对比图片
  | 'video' // 视频 / 动图
  | 'audio' // 音频
  | 'text' // 提示词 / 文本配置
  | 'attachment'; // 截图及其他附件

export interface AssetRecord {
  id: string;
  name: string;
  type: AssetType;
  mimeType: string;
  dataUrl: string; // Data URL or Public URL
  size: number;
  width?: number;
  height?: number;
  createdAt: number;
}

export interface WorkflowAssetRecord {
  workflowId: string;
  assetId: string;
  assetType: AssetType;
  caption?: string;
  order: number;
  nodeId?: number | string; // 可选关联到具体节点
  paramName?: string; // 绑定的具体参数或输入端口 (如 "image", "mask", "widget[0]")
  slotIndex?: number; // 关联的端口或Widget索引
}

export interface AssetUsage {
  workflowId: string;
  workflowName: string;
  modelInfo: string;
  isCover: boolean;
  assetType?: AssetType;
  caption?: string;
}

export interface WorkflowNoteRecord {
  workflowId: string;
  markdown: string;
  updatedAt: number;
}

export interface SubgraphDefinition {
  id: string;
  title: string;
  color: string;
  stage?: string;
  nodeIds: string[];
  collapsed: boolean;
  source?: 'auto' | 'custom' | 'native';
}

export type LayoutAlgorithm =
  | 'original'
  | 'smart'
  | 'quick'
  | 'advanced'
  | 'semantic'
  | 'functional'
  | 'functional_ai'
  | 'custom';
export type LayoutViewId = 'original' | 'smart' | 'semantic' | 'functional' | 'functional_ai';
export type LayoutDirection = 'LR' | 'TB';

export interface LayoutViewAiMeta {
  providerId?: string;
  model?: string;
  summary?: string;
  generatedAt: number;
}

export interface LayoutViewCleanBaseline {
  direction: LayoutDirection;
  nodePositions: Record<string, { x: number; y: number }>;
  nodeSizes?: Record<string, [number, number]>;
  collapsedNodeIds?: string[];
  groupPositions: Record<string, [number, number, number, number]>;
  organizedGroups?: ComfyGroup[];
  subgraphs: SubgraphDefinition[];
}

export interface LayoutViewSlot {
  viewId: LayoutViewId;
  direction: LayoutDirection;
  nodePositions: Record<string, { x: number; y: number }>;
  nodeSizes?: Record<string, [number, number]>;
  collapsedNodeIds?: string[];
  groupPositions: Record<string, [number, number, number, number]>;
  organizedGroups?: ComfyGroup[];
  subgraphs: SubgraphDefinition[];
  viewport?: { x: number; y: number; zoom: number };
  /** Whether the user manually dragged nodes or altered subgraphs inside this view */
  isModified?: boolean;
  /** Whether workflow topology changed after this slot was last computed or synced */
  isStale?: boolean;
  /** Deterministic node/link topology fingerprint when slot was last aligned */
  topologySignature?: string;
  /** Metadata recorded when generated via AI semantic grouping */
  aiMeta?: LayoutViewAiMeta;
  /** Clean algorithmic/AI baseline retained when user manually modifies positions */
  cleanBaseline?: LayoutViewCleanBaseline;
  updatedAt: number;
}

export interface WorkflowLayoutRecord {
  workflowId: string;
  layoutType: LayoutAlgorithm;
  activeViewId?: LayoutViewId;
  isModified?: boolean;
  aiMeta?: LayoutViewAiMeta;
  direction: LayoutDirection;
  nodePositions: Record<string, { x: number; y: number }>;
  nodeSizes?: Record<string, [number, number]>;
  collapsedNodeIds?: string[];
  groupPositions?: Record<string, [number, number, number, number]>;
  organizedGroups?: ComfyGroup[];
  subgraphs?: SubgraphDefinition[];
  viewport: { x: number; y: number; zoom: number };
  views?: Partial<Record<LayoutViewId, LayoutViewSlot>>;
  updatedAt: number;
}

export type WorkflowVersionSource = 'manual' | 'ai_patch' | 'control_edit' | 'import' | 'rollback';

export interface WorkflowVersionRecord {
  id: string;
  workflowId: string;
  label: string;
  source: WorkflowVersionSource;
  nodeCount: number;
  linkCount: number;
  rawJson: string;
  createdAt: number;
}
