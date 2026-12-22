/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Host-level trace vocabulary.
 *
 * Span names are part of FlowLens observability, not Core or Pack contracts.
 * Keeping them here prevents adapters and stores from drifting on literals.
 */

export const TRACE_SPANS = {
  agentRequest: 'agent.request',
  agentRouter: 'agent.router',
  agentError: 'agent.error',
  workflowFastPath: 'workflow.comfy_fast_path',
  semanticGroupLlm: 'workflow.semantic_group_llm',
  skillSelect: 'skill.select',
  promptAssemble: 'prompt.assemble',
  proposalValidate: 'proposal.validate',
  sseStreamOutput: 'sse.stream_output',
  openCodeConfigCheck: 'opencode.config_check',
  openCodeScopeQueue: 'opencode.scope_queue',
  openCodeSession: 'opencode.session',
  openCodeSessionMessage: 'opencode.session_message',
  openCodeStream: 'opencode.stream',
  openCodeToolCall: 'opencode.tool_call',
  openCodeToolResult: 'opencode.tool_result',
  openCodeUsage: 'opencode.usage',
  openCodeError: 'opencode.error',
  pythonProxyConfigCheck: 'python_proxy.config_check',
  pythonProxyForwardSse: 'python_proxy.forward_sse'
} as const;

export function llmSpanName(providerId: string): string {
  return `llm.${providerId}`;
}

export function toolSpanName(toolName: string): string {
  return `tool.${toolName}`;
}
