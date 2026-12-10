/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyNode, ComfyWorkflowRaw } from '../../../types/workflow';
import { classifyAndGroupWorkflow } from '../../workflowOrganizer';
import { WorkflowControlKnob, WorkflowTourChapter } from '../protocol';
import { extractControlSurfaceAndDependencies } from './controlSurfaceExtractor';
import { getNodeLabel } from './sharedAnalyzerUtils';

export function buildGuidedTourChapters(
  raw: ComfyWorkflowRaw,
  modelInfoHint?: string
): WorkflowTourChapter[] {
  const { assignments } = classifyAndGroupWorkflow(raw);
  const { knobs } = extractControlSurfaceAndDependencies(raw, modelInfoHint);
  const nodeMap = new Map((raw.nodes || []).map(n => [String(n.id), n]));
  const knobByNode = new Map<string, WorkflowControlKnob[]>();
  for (const k of knobs) {
    const arr = knobByNode.get(k.nodeId) || [];
    arr.push(k);
    knobByNode.set(k.nodeId, arr);
  }

  return assignments.map((grp, index) => {
    const nodesInStage = grp.nodeIds
      .map(id => nodeMap.get(id))
      .filter((n): n is ComfyNode => Boolean(n));

    const signalFlow =
      nodesInStage
        .slice(0, 4)
        .map(n => `#${n.id} ${getNodeLabel(n)}`)
        .join(' → ') + (nodesInStage.length > 4 ? ` (+${nodesInStage.length - 4})` : '');

    const chapterKnobs = grp.nodeIds
      .flatMap(id => knobByNode.get(id) || [])
      .slice(0, 3)
      .map(k => ({
        nodeId: k.nodeId,
        nodeTitle: k.nodeTitle,
        paramLabel: k.paramLabel,
        value: k.currentValue
      }));

    let summary = `包含 ${nodesInStage.length} 个核心节点，负责该阶段的张量/信号处理。`;
    switch (grp.stage) {
      case 'loaders':
        summary = `装配底层生成所需权重（如 UNET、CLIP、VAE 及可选 LoRA），决定模型精度与显存上限。`;
        break;
      case 'inputs':
        summary = `接入外部参考图像/遮罩/视频并做尺寸对齐或模糊预处理，为后续编码准备标准化输入。`;
        break;
      case 'conditioning':
        summary = `将自然语言指令或参考图特征编码为 Conditioning 向量，控制生成内容与约束边界。`;
        break;
      case 'sampling':
        summary = `在潜空间（Latent）按设定步数、CFG 与噪声调度器迭代去噪，是生成质量与速度的核心枢纽。`;
        break;
      case 'decode_upscale':
        summary = `通过 VAE 将潜空间特征解码为像素图像/视频帧，并接入超分或色彩后处理。`;
        break;
      case 'output':
        summary = `汇总最终结果图像/视频或预览输出端口，完成产物落盘与界面展示。`;
        break;
      default:
        summary = `汇总参数常量或辅助路由分支，负责节点间的参数复用与信号透传。`;
        break;
    }

    return {
      id: grp.groupId || `chapter_${index + 1}`,
      order: index + 1,
      title: grp.title,
      stageLabel: grp.stage,
      summary,
      signalFlow,
      nodeIds: grp.nodeIds,
      keyKnobs: chapterKnobs
    };
  });
}
