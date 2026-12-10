/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ComfyExecutionMode } from '../../../src/lib/backend/comfyProtocol.ts';
import type { IComfyUiGateway } from './gatewayInterface.ts';
import { defaultComfyUiGateway } from './httpComfyGateway.ts';
import { defaultSimulatedComfyUiGateway } from './sim/simulatedComfyGateway.ts';

export interface ComfyGatewayResolution {
  mode: ComfyExecutionMode;
  gateway: IComfyUiGateway;
}

export function normalizeComfyExecutionMode(rawMode: unknown): ComfyExecutionMode {
  return rawMode === 'sim' ? 'sim' : 'live';
}

export function resolveComfyUiGateway(
  rawMode: unknown,
  overrides?: Partial<Record<ComfyExecutionMode, IComfyUiGateway>>
): ComfyGatewayResolution {
  const mode = normalizeComfyExecutionMode(rawMode);
  if (mode === 'sim') {
    return {
      mode: 'sim',
      gateway: overrides?.sim ?? defaultSimulatedComfyUiGateway
    };
  }
  return {
    mode: 'live',
    gateway: overrides?.live ?? defaultComfyUiGateway
  };
}
