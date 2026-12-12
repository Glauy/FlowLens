/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  WorkflowGateContext,
  WorkflowGateDecision
} from './types.ts';

/**
 * Safe default:
 * - `warn` allows;
 * - user/cost/destructive/permission gates ask;
 * - `block` denies.
 *
 * Hosts should provide a real evaluator for interactive products.
 */
export function defaultGateEvaluator(context: WorkflowGateContext): WorkflowGateDecision {
  const { gate } = context;
  if (gate.effect === 'warn') {
    return { effect: 'allow' };
  }
  if (
    gate.type === 'user_confirm' ||
    gate.type === 'cost' ||
    gate.type === 'destructive' ||
    gate.type === 'permission'
  ) {
    return {
      effect: 'ask',
      message: gate.message ?? `Gate "${gate.id}" requires approval.`
    };
  }
  if (gate.effect === 'block') {
    return {
      effect: 'deny',
      message: gate.message ?? `Gate "${gate.id}" blocked the workflow.`
    };
  }
  return {
    effect: 'ask',
    message: gate.message ?? `Gate "${gate.id}" requires input.`
  };
}
