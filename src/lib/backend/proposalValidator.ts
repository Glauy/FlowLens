/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ComfyWorkflowRaw } from '../../types/workflow';
import { SemanticGroupAssignment } from '../workflowOrganizer/organizerTypes';
import { WorkflowProposalAction } from './protocol';

const ALLOWED_CSS_COLOR_TOKENS = new Set([
  'var(--color-primary-text)',
  'var(--color-status-info-text)',
  'var(--color-status-success-text)',
  'var(--color-status-warning-text)',
  'var(--color-status-danger-text)',
  'var(--color-text-muted)'
]);

/**
 * Sanitizes group assignments coming from Rule Engine or Python Backend:
 * - Filters out non-existent/hallucinated node IDs
 * - Guarantees exclusive node ownership across groups (no node in two groups)
 * - Enforces safe theme-token colors
 */
export function sanitizeGroupAssignments(
  raw: ComfyWorkflowRaw,
  assignments: SemanticGroupAssignment[]
): { sanitized: SemanticGroupAssignment[]; warnings: string[] } {
  const validNodeIds = new Set((raw.nodes || []).map(n => String(n.id)));
  const claimedNodeIds = new Set<string>();
  const warnings: string[] = [];
  const sanitized: SemanticGroupAssignment[] = [];

  assignments.forEach((group, idx) => {
    const cleanNodeIds: string[] = [];
    for (const rawId of group.nodeIds || []) {
      const id = String(rawId);
      if (!validNodeIds.has(id)) {
        warnings.push(`Ignored unknown nodeId "${id}" in group "${group.title}"`);
        continue;
      }
      if (claimedNodeIds.has(id)) {
        warnings.push(`Deduplicated nodeId "${id}" already assigned to another group`);
        continue;
      }
      claimedNodeIds.add(id);
      cleanNodeIds.push(id);
    }

    if (cleanNodeIds.length === 0) return;

    sanitized.push({
      groupId: group.groupId || `group_${idx + 1}`,
      title: (group.title || `阶段分组 ${idx + 1}`).trim().slice(0, 48),
      stage: group.stage || 'utility',
      order: typeof group.order === 'number' ? group.order : idx + 1,
      color: ALLOWED_CSS_COLOR_TOKENS.has(group.color) ? group.color : 'var(--color-primary-text)',
      nodeIds: cleanNodeIds
    });
  });

  return { sanitized, warnings };
}

/**
 * Validates and sanitizes all proposal actions returned by Python Backend before Web state mutation.
 * When `raw` is omitted (e.g., library-wide context), node-level canvas checks skip gracefully.
 */
export function validateAndSanitizeProposal(
  raw: ComfyWorkflowRaw | null,
  actions: WorkflowProposalAction[]
): { validActions: WorkflowProposalAction[]; warnings: string[] } {
  const validNodeIds = raw ? new Set((raw.nodes || []).map(n => String(n.id))) : null;
  const validActions: WorkflowProposalAction[] = [];
  const warnings: string[] = [];

  for (const action of actions) {
    if (!action || typeof action !== 'object') continue;

    switch (action.type) {
      case 'ASSIGN_GROUPS': {
        if (!raw) {
          if (Array.isArray(action.assignments) && action.assignments.length > 0) {
            validActions.push(action);
          }
          break;
        }
        const res = sanitizeGroupAssignments(raw, action.assignments || []);
        warnings.push(...res.warnings);
        if (res.sanitized.length > 0) {
          validActions.push({
            type: 'ASSIGN_GROUPS',
            workflowId: action.workflowId,
            assignments: res.sanitized,
            rationale: action.rationale
          });
        }
        break;
      }

      case 'FOCUS_NODES': {
        const cleanIds = (action.nodeIds || [])
          .map(String)
          .filter(id => (!validNodeIds ? true : validNodeIds.has(id)));
        if (cleanIds.length > 0) {
          validActions.push({
            type: 'FOCUS_NODES',
            workflowId: action.workflowId,
            nodeIds: Array.from(new Set(cleanIds)),
            reason: action.reason
          });
        }
        break;
      }

      case 'SUGGEST_TAGS': {
        const cleanTags = (action.tags || [])
          .filter(t => t && typeof t.name === 'string' && t.name.trim().length > 0)
          .map(t => ({
            category: String(t.category || 'custom').trim(),
            name: t.name.trim().slice(0, 32)
          }));
        if (cleanTags.length > 0) {
          validActions.push({
            type: 'SUGGEST_TAGS',
            workflowId: action.workflowId,
            workflowName: action.workflowName,
            tags: cleanTags
          });
        }
        break;
      }

      case 'DRAFT_NOTE': {
        if (typeof action.markdown === 'string' && action.markdown.trim().length > 0) {
          validActions.push({
            type: 'DRAFT_NOTE',
            workflowId: action.workflowId,
            workflowName: action.workflowName,
            mode: action.mode || 'append',
            markdown: action.markdown.trim()
          });
        }
        break;
      }

      case 'CREATE_WORKFLOW': {
        if (
          action.name?.trim() &&
          action.rawWorkflow &&
          Array.isArray(action.rawWorkflow.nodes) &&
          action.rawWorkflow.nodes.length > 0
        ) {
          validActions.push({
            ...action,
            name: action.name.trim().slice(0, 80)
          });
        } else {
          warnings.push('Ignored malformed CREATE_WORKFLOW proposal');
        }
        break;
      }

      case 'LINK_ASSET': {
        if (action.workflowId && action.assetId) {
          validActions.push(action);
        } else {
          warnings.push('Ignored LINK_ASSET missing workflowId or assetId');
        }
        break;
      }

      case 'OPEN_WORKFLOW': {
        if (action.workflowId) {
          validActions.push(action);
        }
        break;
      }
    }
  }

  return { validActions, warnings };
}
