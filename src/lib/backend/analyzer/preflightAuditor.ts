/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyWorkflowRaw } from '../../../types/workflow';
import { ModelDependencyItem, PreflightDiagnostic } from '../protocol';
import { extractControlSurfaceAndDependencies } from './controlSurfaceExtractor';
import { getNodeLabel, inferSamplerParams } from './sharedAnalyzerUtils';

export function runPreflightAudit(
  raw: ComfyWorkflowRaw,
  modelInfoHint: string | undefined,
  linkedAssetCount: number
): {
  modelFamily: string;
  quantization?: string;
  estimatedVramTier: string;
  dependencies: ModelDependencyItem[];
  diagnostics: PreflightDiagnostic[];
} {
  const surface = extractControlSurfaceAndDependencies(raw, modelInfoHint);
  const diagnostics: PreflightDiagnostic[] = [];
  const nodes = raw.nodes || [];
  const links = raw.links || [];

  const connectedNodeIds = new Set<string>();
  const connectedTargetSlotSet = new Set<string>();
  for (const link of links) {
    connectedNodeIds.add(String(link[1]));
    connectedNodeIds.add(String(link[3]));
    connectedTargetSlotSet.add(`${link[3]}:${link[4]}`);
  }

  // 1. Distilled LoRA vs Sampler Steps check
  const distilledLoras = surface.dependencies.filter(
    d => d.role === 'LoRA 权重' && /lightning|turbo|lcm|hyper|4step|8step/i.test(d.fileName)
  );
  const samplerNodes = nodes.filter(n => (n.type || '').toLowerCase().includes('sampler'));
  if (distilledLoras.length > 0 && samplerNodes.length > 0) {
    const highStepSamplers = samplerNodes.filter(s => {
      const m = inferSamplerParams(s);
      return m.steps !== undefined && m.steps > 12;
    });
    if (highStepSamplers.length > 0) {
      const firstSteps = inferSamplerParams(highStepSamplers[0]).steps;
      diagnostics.push({
        id: 'diag_distill_steps',
        severity: 'warning',
        title: '蒸馏加速 LoRA 与采样步数不匹配',
        detail: `检测到加速权重 ${distilledLoras[0].fileName}，但采样器当前 steps=${firstSteps} 偏高。`,
        suggestion: '建议将 KSampler 的 steps 调整为 4–8 步，避免推理耗时翻倍或画面过拟合。',
        nodeIds: [...distilledLoras.map(d => d.nodeId), ...highStepSamplers.map(s => String(s.id))]
      });
    } else {
      diagnostics.push({
        id: 'diag_distill_ok',
        severity: 'ok',
        title: '加速 LoRA 与采样步数匹配',
        detail: `已挂载 ${distilledLoras[0].fileName} 且采样步数处于低步数加速区间。`,
        nodeIds: [distilledLoras[0].nodeId]
      });
    }
  }

  // 2. Flux / Qwen / AuraFlow CFG check
  const isLowCfgArch = /flux|qwen|auraflow|z-image/i.test(surface.modelFamily);
  if (isLowCfgArch && samplerNodes.length > 0) {
    const highCfgNodes = samplerNodes.filter(s => {
      const m = inferSamplerParams(s);
      return m.cfg !== undefined && m.cfg > 2.8;
    });
    if (highCfgNodes.length > 0) {
      const cfgVal = inferSamplerParams(highCfgNodes[0]).cfg;
      diagnostics.push({
        id: 'diag_cfg_high',
        severity: 'warning',
        title: `${surface.modelFamily} CFG 参数偏高 (${cfgVal})`,
        detail: `该架构常见配置使用 CFG 1.0–1.5（或依赖 FluxGuidance / CFGNorm 节点）。过高的 CFG 易导致色彩过饱和或伪影。`,
        suggestion: '如发现画面对比度异常炸裂，建议将 CFG 回调至 1.0–1.5。',
        nodeIds: highCfgNodes.map(n => String(n.id))
      });
    }
  }

  // 3. Critical Disconnected Required Ports on Samplers / VAEDecode
  const brokenCoreNodes: { nodeId: string; label: string; missingSlots: string[] }[] = [];
  for (const node of nodes) {
    const t = (node.type || '').toLowerCase();
    const idStr = String(node.id);
    if (t.includes('sampler')) {
      const required = ['model', 'positive', 'latent_image'];
      const missing: string[] = [];
      (node.inputs || []).forEach((inp, idx) => {
        if (required.includes(inp.name.toLowerCase()) && !connectedTargetSlotSet.has(`${idStr}:${idx}`)) {
          missing.push(inp.name);
        }
      });
      if (missing.length > 0) {
        brokenCoreNodes.push({ nodeId: idStr, label: getNodeLabel(node), missingSlots: missing });
      }
    } else if (t === 'vaedecode' || t === 'vaedecodetiled') {
      const missing: string[] = [];
      (node.inputs || []).forEach((inp, idx) => {
        if (
          ['samples', 'vae'].includes(inp.name.toLowerCase()) &&
          !connectedTargetSlotSet.has(`${idStr}:${idx}`)
        ) {
          missing.push(inp.name);
        }
      });
      if (missing.length > 0) {
        brokenCoreNodes.push({ nodeId: idStr, label: getNodeLabel(node), missingSlots: missing });
      }
    }
  }
  if (brokenCoreNodes.length > 0) {
    diagnostics.push({
      id: 'diag_broken_ports',
      severity: 'critical',
      title: `关键执行节点存在必要输入断路 (${brokenCoreNodes.length} 处)`,
      detail: brokenCoreNodes.map(b => `#${b.nodeId} ${b.label} 缺少 ${b.missingSlots.join('/')}`).join('；'),
      suggestion: '运行时将直接报错中断，请定位并补齐上游连线。',
      nodeIds: brokenCoreNodes.map(b => b.nodeId)
    });
  } else {
    diagnostics.push({
      id: 'diag_core_wiring_ok',
      severity: 'ok',
      title: '核心采样与解码端口接线完整',
      detail: '所有 KSampler 与 VAE 解码核心端口均已正确接通上游链路。',
      nodeIds: samplerNodes.slice(0, 2).map(n => String(n.id))
    });
  }

  // 4. Disconnected / Orphan Nodes
  const orphanNodes = nodes.filter(n => {
    const t = (n.type || '').toLowerCase();
    if (/note|markdown|primitive/.test(t)) return false;
    return !connectedNodeIds.has(String(n.id));
  });
  if (orphanNodes.length > 0) {
    diagnostics.push({
      id: 'diag_orphans',
      severity: 'warning',
      title: `存在 ${orphanNodes.length} 个未接通孤立节点`,
      detail: orphanNodes
        .slice(0, 4)
        .map(n => `#${n.id} ${getNodeLabel(n)}`)
        .join('、'),
      suggestion: '可能为废弃分支或实验遗留节点，建议在画布确认后清理或接入链路。',
      nodeIds: orphanNodes.map(n => String(n.id))
    });
  }

  // 5. High Resolution / Video Tiled VAE check
  const hasTiledVae = nodes.some(n => (n.type || '').toLowerCase().includes('tiled'));
  if (
    (surface.resolutionMetrics.width >= 1536 ||
      surface.resolutionMetrics.height >= 1536 ||
      surface.resolutionMetrics.frames >= 81) &&
    !hasTiledVae
  ) {
    diagnostics.push({
      id: 'diag_vram_res',
      severity: 'warning',
      title: '高像素/长视频未检测到 Tiled VAE 分块解码',
      detail: `当前尺寸约 ${surface.resolutionMetrics.width}×${surface.resolutionMetrics.height}（${surface.resolutionMetrics.frames} 帧），解码阶段存在显存峰值爆显存风险。`,
      suggestion: '低显存设备建议替换为 VAEDecodeTiled 节点。',
      nodeIds: nodes
        .filter(n => (n.type || '').toLowerCase().includes('vaedecode'))
        .map(n => String(n.id))
    });
  }

  // 6. Output Sink & Unbound Input Assets
  const outputNodes = nodes.filter(n =>
    /saveimage|previewimage|vhs_videocombine|saveaudio|savevideo/.test((n.type || '').toLowerCase())
  );
  if (outputNodes.length === 0) {
    diagnostics.push({
      id: 'diag_no_sink',
      severity: 'warning',
      title: '未检测到显式输出或预览节点',
      detail: '工作流末尾缺少 SaveImage / PreviewImage / VHS_VideoCombine 节点。',
      suggestion: '请确认最后一步输出是否接入保存或预览节点。',
      nodeIds: []
    });
  }

  const inputMediaNodes = nodes.filter(n =>
    /loadimage|loadvideo|vhs_load|loadaudio/.test((n.type || '').toLowerCase())
  );
  if (inputMediaNodes.length > 0 && linkedAssetCount === 0) {
    diagnostics.push({
      id: 'diag_unbound_assets',
      severity: 'warning',
      title: `${inputMediaNodes.length} 个素材输入槽尚未关联测试素材`,
      detail: `节点 ${inputMediaNodes.map(n => `#${n.id} ${getNodeLabel(n)}`).join('、')} 当前未在知识库中关联本地参考素材。`,
      suggestion: '可直接让助手从「素材资产中心」匹配合适图片/视频并绑定到槽位预览。',
      nodeIds: inputMediaNodes.map(n => String(n.id))
    });
  }

  const severityRank: Record<PreflightDiagnostic['severity'], number> = {
    critical: 0,
    warning: 1,
    ok: 2
  };
  diagnostics.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

  return {
    modelFamily: surface.modelFamily,
    quantization: surface.quantization,
    estimatedVramTier: surface.estimatedVramTier,
    dependencies: surface.dependencies,
    diagnostics
  };
}
