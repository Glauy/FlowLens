/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AssetType, ComfyWorkflowRaw, WorkflowRecord } from '../../types/workflow';

export interface SampleWorkflowData {
  id: string;
  raw: ComfyWorkflowRaw;
  record: WorkflowRecord;
  tags: { categoryKey: string; tagName: string }[];
  note: string;
  assets: {
    name: string;
    type: AssetType;
    dataUrl: string;
    caption: string;
  }[];
}

export function createGraphicSvgDataUrl(
  title: string,
  subtitle: string,
  primaryColor: string,
  secondaryColor: string,
  badgeText: string
): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600" viewBox="0 0 960 600">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#0f172a" />
        <stop offset="40%" stop-color="#1e1b4b" />
        <stop offset="100%" stop-color="#020617" />
      </linearGradient>
      <linearGradient id="accent" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="${primaryColor}" />
        <stop offset="100%" stop-color="${secondaryColor}" />
      </linearGradient>
      <radialGradient id="glow" cx="50%" cy="40%" r="50%">
        <stop offset="0%" stop-color="${primaryColor}" stop-opacity="0.35" />
        <stop offset="100%" stop-color="#000000" stop-opacity="0" />
      </radialGradient>
      <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
        <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill="url(#bg)" />
    <rect width="100%" height="100%" fill="url(#grid)" />
    <circle cx="480" cy="260" r="320" fill="url(#glow)" />
    <g transform="translate(80, 70)">
      <rect x="0" y="0" width="130" height="32" rx="16" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.2)" stroke-width="1"/>
      <text x="65" y="21" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13" font-weight="600" fill="#f8fafc" text-anchor="middle">${badgeText}</text>
    </g>
    <g opacity="0.38" stroke="url(#accent)" stroke-width="2" fill="none">
      <path d="M 120 400 C 260 300, 320 480, 480 340 C 640 200, 700 380, 840 280" />
      <path d="M 160 480 C 300 460, 420 320, 560 390 C 700 460, 760 220, 880 240" stroke-dasharray="6 6"/>
      <circle cx="120" cy="400" r="8" fill="${primaryColor}" />
      <circle cx="480" cy="340" r="10" fill="${secondaryColor}" />
      <circle cx="840" cy="280" r="8" fill="${primaryColor}" />
    </g>
    <g transform="translate(80, 240)">
      <text x="0" y="0" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="44" font-weight="800" fill="#ffffff" letter-spacing="-0.02em">${title}</text>
      <text x="0" y="44" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="20" font-weight="400" fill="#94a3b8">${subtitle}</text>
      <rect x="0" y="75" width="220" height="4" rx="2" fill="url(#accent)" />
      <g transform="translate(0, 110)">
        <text x="0" y="0" font-family="monospace" font-size="14" fill="#64748b">FlowLens Visual Output Benchmark &bull; ComfyUI Architecture</text>
      </g>
    </g>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
