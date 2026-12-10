/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Helper to identify model weight files across any ComfyUI loader
 */
export function isModelWeightFile(s: string): boolean {
  const l = s.toLowerCase().trim();
  return (
    l.endsWith('.safetensors') ||
    l.endsWith('.ckpt') ||
    l.endsWith('.gguf') ||
    l.endsWith('.pt') ||
    l.endsWith('.bin') ||
    l.endsWith('.sft')
  );
}

/**
 * Resolves model architecture, version, and quantization format
 */
export function resolveModelArchitecture(
  primaryModelFiles: string[],
  vaes: string[],
  loras: string[],
  textEncoders: string[],
  nodeTitles: string[],
  nodeTypes: string[]
): { modelInfo: string; quantization?: string; modelVersion?: string } {
  const allSignals = [
    ...primaryModelFiles,
    ...vaes,
    ...loras,
    ...textEncoders,
    ...nodeTitles,
    ...nodeTypes
  ].map(s => s.toLowerCase());

  const fullText = allSignals.join(' | ');

  // 1. Detect Quantization & Precision format
  let quantization: string | undefined;
  if (/int8|int_8|q8_0|q8_1/.test(fullText)) {
    quantization = 'INT8';
  } else if (/int4|int_4|q4_k|q4_0|q4_1/.test(fullText)) {
    quantization = 'INT4';
  } else if (/fp8|fp_8|e4m3fn|e5m2/.test(fullText)) {
    quantization = 'FP8';
  } else if (/bnb-nf4|nf4/.test(fullText)) {
    quantization = 'NF4';
  } else if (/gguf/.test(fullText)) {
    quantization = 'GGUF';
  } else if (/bf16/.test(fullText)) {
    quantization = 'BF16';
  } else if (/fp16/.test(fullText)) {
    quantization = 'FP16';
  }

  // A. Audio & Speech Models
  if (/index[-_]?tts|indextts/.test(fullText)) {
    return { modelInfo: 'Index-TTS', quantization, modelVersion: '1.0' };
  }
  if (/ace[-_]?step|acestep|ace[-_]?studio|acesinging/.test(fullText)) {
    if (/step/.test(fullText)) {
      return { modelInfo: 'ACE-Step', quantization, modelVersion: 'Step' };
    }
    return { modelInfo: 'ACE Studio', quantization, modelVersion: '1.0' };
  }
  if (/cosy[-_]?voice|cosyvoice/.test(fullText)) {
    if (/2\.0|2_0|v2/.test(fullText)) {
      return { modelInfo: 'CosyVoice 2.0', quantization, modelVersion: '2.0' };
    }
    return { modelInfo: 'CosyVoice', quantization, modelVersion: '1.0' };
  }
  if (/f5[-_]?tts|f5tts/.test(fullText)) {
    return { modelInfo: 'F5-TTS', quantization, modelVersion: '1.0' };
  }
  if (/chat[-_]?tts|chattts/.test(fullText)) {
    return { modelInfo: 'ChatTTS', quantization, modelVersion: '1.0' };
  }

  // B. Mainstream Video Diffusion Models
  if (/minimax[-_]?h3|minimax|hailuo|h3[-_]?video/.test(fullText)) {
    if (/video[-_]?01|video01/.test(fullText)) {
      return { modelInfo: 'MiniMax Video-01', quantization, modelVersion: 'Video-01' };
    }
    return { modelInfo: 'MiniMax H3', quantization, modelVersion: 'H3' };
  }

  if (
    /wan2\.1|wan_2\.1|wan[-_]2\.1|wanvideo|wan[-_]video/.test(fullText) ||
    (/wan/.test(fullText) && /14b|1\.3b|video|i2v|t2v/.test(fullText))
  ) {
    if (/14b/.test(fullText)) {
      return { modelInfo: 'Wan 2.1 14B', quantization, modelVersion: '14B' };
    }
    if (/1\.3b/.test(fullText)) {
      return { modelInfo: 'Wan 2.1 1.3B', quantization, modelVersion: '1.3B' };
    }
    return { modelInfo: 'Wan 2.1', quantization, modelVersion: '2.1' };
  }

  if (/ltx[-_]?video|ltxv|ltx/.test(fullText)) {
    if (/0\.9\.5|0_9_5|v0\.9\.5/.test(fullText)) {
      return { modelInfo: 'LTX-Video 0.9.5', quantization, modelVersion: '0.9.5' };
    }
    if (/0\.9\.1|0_9_1|v0\.9\.1/.test(fullText)) {
      return { modelInfo: 'LTX-Video 0.9.1', quantization, modelVersion: '0.9.1' };
    }
    return { modelInfo: 'LTX-Video', quantization, modelVersion: '0.9' };
  }

  if (/krea[-_]?2|krea2|krea[-_]?video/.test(fullText)) {
    return { modelInfo: 'Krea 2', quantization, modelVersion: '2.0' };
  }

  if (/hunyuan|hyvideo/.test(fullText)) {
    if (/i2v/.test(fullText)) {
      return { modelInfo: 'HunyuanVideo I2V', quantization, modelVersion: 'I2V' };
    }
    return { modelInfo: 'HunyuanVideo', quantization, modelVersion: '1.0' };
  }

  if (/cogvideo/.test(fullText)) {
    if (/2b/.test(fullText)) {
      return { modelInfo: 'CogVideoX 2B', quantization, modelVersion: '2B' };
    }
    return { modelInfo: 'CogVideoX', quantization, modelVersion: '5B' };
  }

  // C. Qwen Image Family
  const hasQwen = /qwen|qi2/.test(fullText);
  if (
    hasQwen &&
    (/image|img|2\.1|2_1|2\.0|2_0|vl/.test(fullText) ||
      allSignals.some(s => s.includes('qwen image') || s.includes('qwen_image')))
  ) {
    if (/2\.1|2_1|qi2/.test(fullText)) {
      return { modelInfo: 'Qwen Image 2.1', quantization, modelVersion: '2.1' };
    }
    if (/2\.0|2_0|v2/.test(fullText)) {
      return { modelInfo: 'Qwen Image 2.0', quantization, modelVersion: '2.0' };
    }
    return { modelInfo: 'Qwen Image', quantization, modelVersion: '1.0' };
  }

  // D. MOSS Series
  if (/moss[-_]?(tts|audio|speech)/.test(fullText)) {
    return { modelInfo: 'MOSS-TTS', quantization, modelVersion: '1.0' };
  }
  if (/moss/.test(fullText)) {
    return { modelInfo: 'MOSS', quantization, modelVersion: '2.0' };
  }

  // E. Z-Image Family
  if (/z[-_]?image|zhixiang/.test(fullText)) {
    if (/turbo/.test(fullText)) {
      return { modelInfo: 'Z-Image Turbo', quantization, modelVersion: 'Turbo' };
    }
    if (/2\.1|2_1|v2\.1/.test(fullText)) {
      return { modelInfo: 'Z-Image 2.1', quantization, modelVersion: '2.1' };
    }
    if (/2\.0|2_0|v2/.test(fullText)) {
      return { modelInfo: 'Z-Image 2.0', quantization, modelVersion: '2.0' };
    }
    return { modelInfo: 'Z-Image', quantization, modelVersion: '1.0' };
  }

  // F. Flux.1 Family
  if (/flux/.test(fullText)) {
    if (/schnell/.test(fullText)) {
      return { modelInfo: 'Flux.1 Schnell', quantization, modelVersion: 'Schnell' };
    }
    if (/dev/.test(fullText)) {
      return { modelInfo: 'Flux.1 Dev', quantization, modelVersion: 'Dev' };
    }
    if (/fill/.test(fullText)) {
      return { modelInfo: 'Flux.1 Fill', quantization, modelVersion: 'Fill' };
    }
    if (/depth|canny/.test(fullText)) {
      return { modelInfo: 'Flux.1 Tools', quantization, modelVersion: 'Tools' };
    }
    if (/krea/.test(fullText)) {
      return { modelInfo: 'Flux.1 Krea', quantization, modelVersion: 'Krea' };
    }
    return { modelInfo: 'Flux.1', quantization, modelVersion: '1.0' };
  }

  // G. SDXL Family & Variants
  if (/pony/.test(fullText)) {
    return { modelInfo: 'Pony XL', quantization, modelVersion: 'V6' };
  }
  if (/illustrious/.test(fullText)) {
    return { modelInfo: 'Illustrious XL', quantization, modelVersion: 'XL' };
  }
  if (/sdxl|sd_xl|xl_base|animagine/.test(fullText)) {
    if (/turbo|lightning/.test(fullText)) {
      return { modelInfo: 'SDXL Turbo', quantization, modelVersion: 'Turbo' };
    }
    return { modelInfo: 'SDXL', quantization, modelVersion: '1.0' };
  }

  // H. SD 3 / SD 3.5
  if (/sd3\.5|sd_3\.5/.test(fullText)) {
    return { modelInfo: 'SD 3.5', quantization, modelVersion: '3.5' };
  }
  if (/sd3|sd_3/.test(fullText)) {
    return { modelInfo: 'SD 3', quantization, modelVersion: '3.0' };
  }

  // I. SD 1.5
  if (/1\.5|v1-5|sd1\.5|realisticvision|dreamshaper/.test(fullText)) {
    return { modelInfo: 'SD 1.5', quantization, modelVersion: '1.5' };
  }

  // J. Other Modern Architectural Variants
  if (/kolors|chatglm/.test(fullText)) {
    return { modelInfo: 'Kolors', quantization, modelVersion: '1.0' };
  }
  if (/pixart/.test(fullText)) {
    return { modelInfo: 'PixArt-Sigma', quantization, modelVersion: 'Sigma' };
  }

  // K. Fallback heuristic from primary checkpoint file
  if (primaryModelFiles.length > 0) {
    const rawName = primaryModelFiles[0].replace(/\.[^/.]+$/, '').split(/[-_]/)[0];
    if (rawName && rawName.length > 2) {
      return { modelInfo: rawName, quantization };
    }
  }

  return { modelInfo: 'Universal', quantization };
}
