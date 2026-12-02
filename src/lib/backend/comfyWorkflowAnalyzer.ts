/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyNode, ComfyWorkflowRaw, WorkflowRecord } from '../../types/workflow';
import { extractMetadata } from '../parser';
import { classifyAndGroupWorkflow } from '../workflowOrganizer';
import {
  ModelDependencyItem,
  PreflightDiagnostic,
  WorkflowControlKnob,
  WorkflowDiffRow,
  WorkflowTourChapter
} from './protocol';

function isWeightFile(val: unknown): boolean {
  if (typeof val !== 'string') return false;
  const lower = val.toLowerCase().trim();
  return (
    lower.endsWith('.safetensors') ||
    lower.endsWith('.ckpt') ||
    lower.endsWith('.gguf') ||
    lower.endsWith('.pt') ||
    lower.endsWith('.bin') ||
    lower.endsWith('.sft')
  );
}

function truncateText(s: string, maxLen = 68): string {
  const clean = s.replace(/\s+/g, ' ').trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

function getNodeLabel(node: ComfyNode): string {
  return (node.title || node.type || `Node #${node.id}`).trim();
}

function inferSamplerParams(node: ComfyNode): {
  steps?: number;
  cfg?: number;
  samplerName?: string;
  scheduler?: string;
  denoise?: number;
} {
  const vals = Array.isArray(node.widgets_values) ? node.widgets_values : [];
  const t = (node.type || '').toLowerCase();

  // Standard ComfyUI KSampler: [seed, control_after_generate, steps, cfg, sampler_name, scheduler, denoise]
  if (t === 'ksampler' && vals.length >= 6) {
    const steps = typeof vals[2] === 'number' ? vals[2] : undefined;
    const cfg = typeof vals[3] === 'number' ? vals[3] : undefined;
    const samplerName = typeof vals[4] === 'string' ? vals[4] : undefined;
    const scheduler = typeof vals[5] === 'string' ? vals[5] : undefined;
    const denoise = typeof vals[6] === 'number' ? vals[6] : undefined;
    return { steps, cfg, samplerName, scheduler, denoise };
  }

  // KSamplerAdvanced: [add_noise, noise_seed, control, steps, cfg, sampler_name, scheduler, start, end, return_noise]
  if (t === 'ksampleradvanced' && vals.length >= 7) {
    return {
      steps: typeof vals[3] === 'number' ? vals[3] : undefined,
      cfg: typeof vals[4] === 'number' ? vals[4] : undefined,
      samplerName: typeof vals[5] === 'string' ? vals[5] : undefined,
      scheduler: typeof vals[6] === 'string' ? vals[6] : undefined
    };
  }

  // Generic heuristic fallback for custom samplers
  const knownSamplers = [
    'euler',
    'euler_ancestral',
    'dpmpp_2m',
    'dpmpp_sde',
    'dpmpp_2m_sde',
    'uni_pc',
    'ddim',
    'lcm',
    'res_multistep'
  ];
  const knownSchedulers = ['normal', 'karras', 'exponential', 'sgm_uniform', 'simple', 'beta', 'ddim_uniform'];

  const samplerName = vals.find(
    v => typeof v === 'string' && knownSamplers.some(k => v.toLowerCase().includes(k))
  ) as string | undefined;
  const scheduler = vals.find(
    v => typeof v === 'string' && knownSchedulers.includes(v.toLowerCase())
  ) as string | undefined;

  const smallInts = vals.filter(
    v => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 150
  ) as number[];
  const steps = smallInts[0];
  const floatCfg = vals.find(
    v => typeof v === 'number' && v >= 0.5 && v <= 20 && v !== steps
  ) as number | undefined;

  return { steps, cfg: floatCfg, samplerName, scheduler };
}

function estimateVramTier(
  modelFamily: string,
  quantization: string | undefined,
  maxWidth: number,
  maxHeight: number,
  videoFrames: number
): string {
  const lower = `${modelFamily} ${quantization || ''}`.toLowerCase();
  const isQuantized = /fp8|gguf|int8|int4|nf4/.test(lower);
  const isVideo = /wan|ltx|hunyuan|minimax|cogvideo|krea/.test(lower) || videoFrames > 1;
  const is14B = /14b/.test(lower);
  const isLargeRes = maxWidth * maxHeight >= 1440 * 1440;

  if (is14B && !isQuantized) return '24GB+ 显存 (14B 全精度视频模型)';
  if (is14B && isQuantized) return '16GB–24GB 显存 (14B 量化视频模型)';
  if (isVideo) return isQuantized ? '12GB–16GB 显存 (视频量化链路)' : '16GB–24GB 显存 (视频生成)';
  if (/flux|qwen/.test(lower)) {
    if (isQuantized && !isLargeRes) return '8GB–12GB 显存 (量化轻量配置)';
    if (isQuantized) return '12GB–16GB 显存 (量化高分辨率)';
    return '16GB–24GB 显存 (BF16 主流架构)';
  }
  if (/sdxl|pony|illustrious/.test(lower)) return '8GB–12GB 显存 (SDXL 架构)';
  if (/tts|cosy|index|ace|moss/.test(lower)) return '4GB–8GB 显存 (语音/音频合成)';
  return isQuantized ? '8GB–12GB 显存' : '12GB–16GB 显存';
}

export function extractControlSurfaceAndDependencies(
  raw: ComfyWorkflowRaw,
  modelInfoHint?: string
): {
  modelFamily: string;
  quantization?: string;
  estimatedVramTier: string;
  dependencies: ModelDependencyItem[];
  knobs: WorkflowControlKnob[];
  samplerMetrics: { steps?: number; cfg?: number; samplerName?: string; scheduler?: string };
  resolutionMetrics: { width: number; height: number; frames: number };
} {
  const { meta, modelInfo: detectedModel } = extractMetadata(raw);
  const modelFamily = modelInfoHint || detectedModel || 'Universal';
  const dependencies: ModelDependencyItem[] = [];
  const knobs: WorkflowControlKnob[] = [];

  let firstSteps: number | undefined;
  let firstCfg: number | undefined;
  let firstSamplerName: string | undefined;
  let firstScheduler: string | undefined;
  let maxWidth = 0;
  let maxHeight = 0;
  let maxFrames = 1;

  for (const node of raw.nodes || []) {
    const idStr = String(node.id);
    const title = getNodeLabel(node);
    const t = (node.type || '').toLowerCase();
    const vals = Array.isArray(node.widgets_values) ? node.widgets_values : [];

    // 1. Dependencies (Model Weight Files)
    const weightFiles = vals.filter((v): v is string => typeof v === 'string' && isWeightFile(v));
    for (const fileName of weightFiles) {
      let role = '组件权重';
      if (t.includes('unet') || t.includes('diffusion')) role = 'UNET 主干';
      else if (t.includes('checkpoint')) role = 'Checkpoint 底模';
      else if (t.includes('lora')) role = 'LoRA 权重';
      else if (t.includes('clip') || t.includes('text')) role = 'CLIP 文本编码器';
      else if (t.includes('vae')) role = 'VAE 解码器';
      else if (t.includes('upscale')) role = '超分模型';

      let precision: string | undefined;
      if (/fp8/i.test(fileName)) precision = 'FP8';
      else if (/bf16/i.test(fileName)) precision = 'BF16';
      else if (/fp16/i.test(fileName)) precision = 'FP16';
      else if (/gguf/i.test(fileName)) precision = 'GGUF';

      dependencies.push({ role, fileName, precision, nodeId: idStr });
    }

    // 2. LoRA / Model Shift Knobs
    if (t.includes('lora')) {
      const weight = weightFiles[0] || (typeof vals[0] === 'string' ? vals[0] : 'LoRA');
      const strengthIdx = vals.findIndex(v => typeof v === 'number');
      const strength = strengthIdx >= 0 ? (vals[strengthIdx] as number) : undefined;
      knobs.push({
        id: `knob_${idStr}_lora`,
        category: 'model',
        categoryLabel: '模型微调',
        nodeId: idStr,
        nodeTitle: title,
        paramLabel: `LoRA 强度 (${truncateText(weight, 24)})`,
        currentValue: strength !== undefined ? String(strength) : truncateText(weight, 34),
        widgetIndex: strengthIdx >= 0 ? strengthIdx : undefined,
        valueType: strengthIdx >= 0 ? 'number' : undefined,
        editableValue: strength
      });
    } else if (t.includes('modelsampling')) {
      const shiftIdx = vals.findIndex(v => typeof v === 'number');
      if (shiftIdx >= 0) {
        const shift = vals[shiftIdx] as number;
        knobs.push({
          id: `knob_${idStr}_shift`,
          category: 'model',
          categoryLabel: '模型微调',
          nodeId: idStr,
          nodeTitle: title,
          paramLabel: '采样偏移 (Shift)',
          currentValue: String(shift),
          widgetIndex: shiftIdx,
          valueType: 'number',
          editableValue: shift
        });
      }
    }

    // 3. Prompt / Instruction Knobs
    if (
      t.includes('cliptextencode') ||
      t.includes('textencode') ||
      t.includes('showtext') ||
      t.includes('prompt')
    ) {
      let bestPromptIdx = -1;
      let bestPromptLen = -1;
      vals.forEach((v, idx) => {
        if (typeof v === 'string' && v.trim().length > 2 && !isWeightFile(v)) {
          if (v.length > bestPromptLen) {
            bestPromptLen = v.length;
            bestPromptIdx = idx;
          }
        }
      });
      if (bestPromptIdx >= 0) {
        const promptText = vals[bestPromptIdx] as string;
        const isNegative = /negative|负向|反向/.test(title.toLowerCase());
        knobs.push({
          id: `knob_${idStr}_prompt`,
          category: 'prompt',
          categoryLabel: '提示词控制',
          nodeId: idStr,
          nodeTitle: title,
          paramLabel: isNegative ? '反向提示词' : '正向提示词 / 指令',
          currentValue: truncateText(promptText, 72),
          widgetIndex: bestPromptIdx,
          valueType: 'text',
          editableValue: promptText
        });
      }
    }

    // 4. Sampler Core Knobs (individual editable fields for AI-App mode)
    if (t.includes('sampler')) {
      const parsed = inferSamplerParams(node);
      if (firstSteps === undefined && parsed.steps !== undefined) firstSteps = parsed.steps;
      if (firstCfg === undefined && parsed.cfg !== undefined) firstCfg = parsed.cfg;
      if (!firstSamplerName && parsed.samplerName) firstSamplerName = parsed.samplerName;
      if (!firstScheduler && parsed.scheduler) firstScheduler = parsed.scheduler;

      const isStandard = t === 'ksampler' && vals.length >= 6;
      const isAdvanced = t === 'ksampleradvanced' && vals.length >= 7;

      const stepsIdx = isStandard ? 2 : isAdvanced ? 3 : vals.findIndex(v => v === parsed.steps);
      const cfgIdx = isStandard ? 3 : isAdvanced ? 4 : vals.findIndex(v => v === parsed.cfg);
      const samplerIdx = isStandard ? 4 : isAdvanced ? 5 : vals.findIndex(v => v === parsed.samplerName);
      const schedIdx = isStandard ? 5 : isAdvanced ? 6 : vals.findIndex(v => v === parsed.scheduler);

      if (parsed.steps !== undefined && stepsIdx >= 0) {
        knobs.push({
          id: `knob_${idStr}_steps`,
          category: 'sampler',
          categoryLabel: '采样调度',
          nodeId: idStr,
          nodeTitle: title,
          paramLabel: '采样步数 (Steps)',
          currentValue: String(parsed.steps),
          widgetIndex: stepsIdx,
          valueType: 'number',
          editableValue: parsed.steps
        });
      }
      if (parsed.cfg !== undefined && cfgIdx >= 0) {
        knobs.push({
          id: `knob_${idStr}_cfg`,
          category: 'sampler',
          categoryLabel: '采样调度',
          nodeId: idStr,
          nodeTitle: title,
          paramLabel: '引导强度 (CFG)',
          currentValue: String(parsed.cfg),
          widgetIndex: cfgIdx,
          valueType: 'number',
          editableValue: parsed.cfg
        });
      }
      if (parsed.samplerName && samplerIdx >= 0) {
        const samplerOpts = Array.from(
          new Set([
            parsed.samplerName,
            'euler',
            'euler_ancestral',
            'dpmpp_2m',
            'dpmpp_2m_sde',
            'uni_pc',
            'lcm'
          ])
        );
        knobs.push({
          id: `knob_${idStr}_sampler_name`,
          category: 'sampler',
          categoryLabel: '采样调度',
          nodeId: idStr,
          nodeTitle: title,
          paramLabel: '采样器 (Sampler)',
          currentValue: parsed.samplerName,
          widgetIndex: samplerIdx,
          valueType: 'select',
          editableValue: parsed.samplerName,
          options: samplerOpts
        });
      }
      if (parsed.scheduler && schedIdx >= 0) {
        const schedOpts = Array.from(
          new Set([parsed.scheduler, 'simple', 'normal', 'karras', 'sgm_uniform', 'beta'])
        );
        knobs.push({
          id: `knob_${idStr}_scheduler`,
          category: 'sampler',
          categoryLabel: '采样调度',
          nodeId: idStr,
          nodeTitle: title,
          paramLabel: '调度器 (Scheduler)',
          currentValue: parsed.scheduler,
          widgetIndex: schedIdx,
          valueType: 'select',
          editableValue: parsed.scheduler,
          options: schedOpts
        });
      }
    }

    // 5. Resolution & Video Frames
    if (
      t.includes('emptylatent') ||
      t.includes('emptysd3latent') ||
      t.includes('imagescale') ||
      t.includes('imagetovideo') ||
      t.includes('wan')
    ) {
      const dimEntries: { idx: number; val: number }[] = [];
      vals.forEach((v, idx) => {
        if (typeof v === 'number' && Number.isInteger(v) && v >= 256 && v <= 4096) {
          dimEntries.push({ idx, val: v });
        }
      });
      if (dimEntries.length >= 2) {
        maxWidth = Math.max(maxWidth, dimEntries[0].val);
        maxHeight = Math.max(maxHeight, dimEntries[1].val);
        const framesEntry = vals
          .map((v, idx) => ({ idx, val: v }))
          .find(
            item =>
              typeof item.val === 'number' &&
              Number.isInteger(item.val) &&
              item.val >= 9 &&
              item.val <= 241 &&
              item.idx !== dimEntries[0].idx &&
              item.idx !== dimEntries[1].idx
          );
        if (framesEntry) maxFrames = Math.max(maxFrames, framesEntry.val as number);

        knobs.push({
          id: `knob_${idStr}_width`,
          category: 'resolution',
          categoryLabel: '尺寸规格',
          nodeId: idStr,
          nodeTitle: title,
          paramLabel: '输出宽度 (Width)',
          currentValue: `${dimEntries[0].val}px`,
          widgetIndex: dimEntries[0].idx,
          valueType: 'number',
          editableValue: dimEntries[0].val
        });
        knobs.push({
          id: `knob_${idStr}_height`,
          category: 'resolution',
          categoryLabel: '尺寸规格',
          nodeId: idStr,
          nodeTitle: title,
          paramLabel: '输出高度 (Height)',
          currentValue: `${dimEntries[1].val}px`,
          widgetIndex: dimEntries[1].idx,
          valueType: 'number',
          editableValue: dimEntries[1].val
        });
      }
    }

    // 6. Media Input Slots
    if (/loadimage|loadaudio|loadvideo|vhs_load/.test(t)) {
      const fileHint = vals.find(v => typeof v === 'string' && v.trim().length > 0) as string | undefined;
      knobs.push({
        id: `knob_${idStr}_input`,
        category: 'input',
        categoryLabel: '素材输入',
        nodeId: idStr,
        nodeTitle: title,
        paramLabel: t.includes('audio') ? '音频输入源' : t.includes('video') ? '视频输入源' : '图像输入源',
        currentValue: fileHint ? truncateText(fileHint, 42) : '待绑定本地测试素材'
      });
    }
  }

  const estimatedVramTier = estimateVramTier(
    modelFamily,
    meta.quantization,
    maxWidth,
    maxHeight,
    maxFrames
  );

  return {
    modelFamily,
    quantization: meta.quantization,
    estimatedVramTier,
    dependencies,
    knobs,
    samplerMetrics: {
      steps: firstSteps,
      cfg: firstCfg,
      samplerName: firstSamplerName,
      scheduler: firstScheduler
    },
    resolutionMetrics: {
      width: maxWidth,
      height: maxHeight,
      frames: maxFrames
    }
  };
}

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

  const chapters: WorkflowTourChapter[] = assignments.map((grp, index) => {
    const nodesInStage = grp.nodeIds
      .map(id => nodeMap.get(id))
      .filter((n): n is ComfyNode => Boolean(n));

    const signalFlow = nodesInStage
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

  return chapters;
}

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

  // Build adjacency sets
  const connectedNodeIds = new Set<string>();
  const connectedTargetSlotSet = new Set<string>(); // `${targetId}:${targetSlot}`
  for (const link of links) {
    connectedNodeIds.add(String(link[1]));
    connectedNodeIds.add(String(link[3]));
    connectedTargetSlotSet.add(`${link[3]}:${link[4]}`);
  }

  // 1. Distilled LoRA vs Sampler Steps check
  const distilledLoras = surface.dependencies.filter(
    d =>
      d.role === 'LoRA 权重' &&
      /lightning|turbo|lcm|hyper|4step|8step/i.test(d.fileName)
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
      detail: brokenCoreNodes
        .map(b => `#${b.nodeId} ${b.label} 缺少 ${b.missingSlots.join('/')}`)
        .join('；'),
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

export function compareTwoWorkflows(
  leftWf: WorkflowRecord,
  leftRaw: ComfyWorkflowRaw,
  rightWf: WorkflowRecord,
  rightRaw: ComfyWorkflowRaw
): {
  rows: WorkflowDiffRow[];
  addedNodeTypes: string[];
  removedNodeTypes: string[];
  verdict: string;
} {
  const leftSurf = extractControlSurfaceAndDependencies(leftRaw, leftWf.modelInfo);
  const rightSurf = extractControlSurfaceAndDependencies(rightRaw, rightWf.modelInfo);

  const leftLoras = leftSurf.dependencies
    .filter(d => d.role === 'LoRA 权重')
    .map(d => d.fileName);
  const rightLoras = rightSurf.dependencies
    .filter(d => d.role === 'LoRA 权重')
    .map(d => d.fileName);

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
