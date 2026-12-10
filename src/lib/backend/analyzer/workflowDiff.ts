/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyWorkflowRaw, WorkflowRecord } from '../../../types/workflow';
import { WorkflowDiffRow } from '../protocol';
import { extractControlSurfaceAndDependencies } from './controlSurfaceExtractor';
import { truncateText } from './sharedAnalyzerUtils';

export function compareTwoWorkflows(
  leftWf: Pick<WorkflowRecord, 'id' | 'name' | 'modelInfo' | 'nodeCount' | 'linkCount'>,
  leftRaw: ComfyWorkflowRaw,
  rightWf: Pick<WorkflowRecord, 'id' | 'name' | 'modelInfo' | 'nodeCount' | 'linkCount'>,
  rightRaw: ComfyWorkflowRaw
): {
  rows: WorkflowDiffRow[];
  addedNodeTypes: string[];
  removedNodeTypes: string[];
  verdict: string;
} {
  const leftSurf = extractControlSurfaceAndDependencies(leftRaw, leftWf.modelInfo);
  const rightSurf = extractControlSurfaceAndDependencies(rightRaw, rightWf.modelInfo);

  const leftLoras = leftSurf.dependencies.filter(d => d.role === 'LoRA 权重').map(d => d.fileName);
  const rightLoras = rightSurf.dependencies.filter(d => d.role === 'LoRA 权重').map(d => d.fileName);

  const leftSamplerStr = leftSurf.samplerMetrics.steps
    ? `${leftSurf.samplerMetrics.steps}步 · CFG ${leftSurf.samplerMetrics.cfg ?? '-'} · ${leftSurf.samplerMetrics.samplerName || '-'}`
    : '自定义/无标准 KSampler';
  const rightSamplerStr = rightSurf.samplerMetrics.steps
    ? `${rightSurf.samplerMetrics.steps}步 · CFG ${rightSurf.samplerMetrics.cfg ?? '-'} · ${rightSurf.samplerMetrics.samplerName || '-'}`
    : '自定义/无标准 KSampler';

  const leftResStr =
    leftSurf.resolutionMetrics.width > 0
      ? `${leftSurf.resolutionMetrics.width}×${leftSurf.resolutionMetrics.height}${leftSurf.resolutionMetrics.frames > 1 ? ` (${leftSurf.resolutionMetrics.frames}帧)` : ''}`
      : '自适应/未显式指定';
  const rightResStr =
    rightSurf.resolutionMetrics.width > 0
      ? `${rightSurf.resolutionMetrics.width}×${rightSurf.resolutionMetrics.height}${rightSurf.resolutionMetrics.frames > 1 ? ` (${rightSurf.resolutionMetrics.frames}帧)` : ''}`
      : '自适应/未显式指定';

  const rows: WorkflowDiffRow[] = [
    {
      dimension: '拓扑规模',
      leftValue: `${leftWf.nodeCount} 节点 / ${leftWf.linkCount} 连线`,
      rightValue: `${rightWf.nodeCount} 节点 / ${rightWf.linkCount} 连线`,
      changed: leftWf.nodeCount !== rightWf.nodeCount || leftWf.linkCount !== rightWf.linkCount
    },
    {
      dimension: '模型与精度',
      leftValue: `${leftSurf.modelFamily}${leftSurf.quantization ? ` (${leftSurf.quantization})` : ''}`,
      rightValue: `${rightSurf.modelFamily}${rightSurf.quantization ? ` (${rightSurf.quantization})` : ''}`,
      changed:
        `${leftSurf.modelFamily}-${leftSurf.quantization}` !==
        `${rightSurf.modelFamily}-${rightSurf.quantization}`
    },
    {
      dimension: '显存门槛',
      leftValue: leftSurf.estimatedVramTier,
      rightValue: rightSurf.estimatedVramTier,
      changed: leftSurf.estimatedVramTier !== rightSurf.estimatedVramTier
    },
    {
      dimension: '挂载 LoRA',
      leftValue: leftLoras.length > 0 ? leftLoras.map(f => truncateText(f, 24)).join(' + ') : '无 LoRA',
      rightValue: rightLoras.length > 0 ? rightLoras.map(f => truncateText(f, 24)).join(' + ') : '无 LoRA',
      changed: leftLoras.join('|') !== rightLoras.join('|')
    },
    {
      dimension: '采样策略',
      leftValue: leftSamplerStr,
      rightValue: rightSamplerStr,
      changed: leftSamplerStr !== rightSamplerStr
    },
    {
      dimension: '画幅规格',
      leftValue: leftResStr,
      rightValue: rightResStr,
      changed: leftResStr !== rightResStr
    }
  ];

  const leftTypes = new Set((leftRaw.nodes || []).map(n => n.type).filter(Boolean));
  const rightTypes = new Set((rightRaw.nodes || []).map(n => n.type).filter(Boolean));

  const addedNodeTypes = Array.from(rightTypes).filter(t => !leftTypes.has(t)).slice(0, 8);
  const removedNodeTypes = Array.from(leftTypes).filter(t => !rightTypes.has(t)).slice(0, 8);

  const deltaNodes = rightWf.nodeCount - leftWf.nodeCount;
  const verdict =
    deltaNodes > 4
      ? `《${rightWf.name}》多出 ${deltaNodes} 个节点（引入了 ${addedNodeTypes.slice(0, 3).join('、') || '扩展预处理/后处理'}），控制链路更细致；《${leftWf.name}》结构更紧凑轻量。`
      : deltaNodes < -4
        ? `《${leftWf.name}》链路更完整（多出 ${Math.abs(deltaNodes)} 个节点，包含 ${removedNodeTypes.slice(0, 3).join('、') || '额外控制分支'}）；《${rightWf.name}》更适合快速出图调试。`
        : `两者节点体量相近（差值 ${Math.abs(deltaNodes)} 节点），核心差异体现在 ${
            rows.filter(r => r.changed).map(r => r.dimension).join('、') || '具体参数微调'
          }。`;

  return { rows, addedNodeTypes, removedNodeTypes, verdict };
}
