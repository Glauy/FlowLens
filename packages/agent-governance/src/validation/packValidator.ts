/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  AgentPackManifest,
  AgentPromptDefinition,
  AgentSkillFrontmatter,
  AgentWorkflowDefinition
} from '../contracts/index.ts';

/**
 * Capability provider supplied by the data plane (Agent Core / Tooling).
 * Governance only needs the provider name and the capabilities it exposes; it
 * does not own tool manifests, executors or transport adapters.
 */
export interface AgentCapabilityProvider {
  name: string;
  capabilities?: string[];
}

export interface AgentPackValidationContext {
  workflows?: Iterable<AgentWorkflowDefinition>;
  skills?: Iterable<AgentSkillFrontmatter>;
  tools?: Iterable<AgentCapabilityProvider>;
  prompts?: Iterable<AgentPromptDefinition>;
  /**
   * Capabilities provided by the active runtime. Provider capabilities are
   * added automatically because registering a provider makes them available.
   */
  runtimeCapabilities?: Iterable<string>;
}

export interface AgentPackValidationResult {
  ok: boolean;
  errors: string[];
}

function indexBy<T>(items: Iterable<T> | undefined, key: (item: T) => string): Map<string, T> {
  const map = new Map<string, T>();
  if (!items) return map;
  for (const item of items) {
    map.set(key(item), item);
  }
  return map;
}

function findDuplicates(values: string[] | undefined): string[] {
  if (!values) return [];
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates];
}

function collectCapabilities(tools: Map<string, AgentCapabilityProvider>): Set<string> {
  const capabilities = new Set<string>();
  for (const tool of tools.values()) {
    for (const capability of tool.capabilities ?? []) {
      capabilities.add(capability);
    }
  }
  return capabilities;
}

/**
 * Validates a pack manifest against the resources loaded for that pack.
 *
 * This is deliberately transport- and storage-agnostic: the host supplies the
 * loaded resources and runtime capabilities. The validator only reports
 * reference, duplicate and capability errors.
 */
export function validateAgentPack(
  pack: AgentPackManifest,
  context: AgentPackValidationContext = {}
): AgentPackValidationResult {
  const errors: string[] = [];
  const workflows = indexBy(context.workflows, workflow => workflow.id);
  const skills = indexBy(context.skills, skill => skill.id);
  const tools = indexBy(context.tools, tool => tool.name);
  const prompts = indexBy(context.prompts, prompt => prompt.id);

  const providedCapabilities = collectCapabilities(tools);
  for (const capability of context.runtimeCapabilities ?? []) {
    providedCapabilities.add(capability);
  }

  const resourceLists: Array<{
    label: string;
    values: string[] | undefined;
    loaded: Map<string, unknown>;
  }> = [
    { label: 'workflows', values: pack.workflows, loaded: workflows },
    { label: 'skills', values: pack.skills, loaded: skills },
    { label: 'tools', values: pack.tools, loaded: tools },
    { label: 'prompts', values: pack.prompts, loaded: prompts }
  ];

  for (const { label, values, loaded } of resourceLists) {
    for (const duplicate of findDuplicates(values)) {
      errors.push(`pack.${label}: duplicate id "${duplicate}"`);
    }
    for (const id of values ?? []) {
      if (!loaded.has(id)) {
        errors.push(`pack.${label}: missing loaded resource "${id}"`);
      }
    }
  }

  const checkSkill = (path: string, skillId: string): void => {
    if (!skills.has(skillId)) errors.push(`${path}: missing skill "${skillId}"`);
  };
  const checkTool = (path: string, toolName: string): void => {
    if (!tools.has(toolName)) errors.push(`${path}: missing tool "${toolName}"`);
  };
  const checkPrompt = (path: string, promptId: string): void => {
    if (!prompts.has(promptId)) errors.push(`${path}: missing prompt "${promptId}"`);
  };
  const checkCapability = (path: string, capability: string): void => {
    if (!providedCapabilities.has(capability)) {
      errors.push(`${path}: runtime is missing capability "${capability}"`);
    }
  };

  for (const workflow of workflows.values()) {
    const path = `workflow "${workflow.id}"`;

    for (const skillId of workflow.requires?.skills ?? []) {
      checkSkill(`${path}.requires.skills`, skillId);
    }
    for (const toolName of workflow.requires?.tools ?? []) {
      checkTool(`${path}.requires.tools`, toolName);
    }
    for (const promptId of workflow.requires?.prompts ?? []) {
      checkPrompt(`${path}.requires.prompts`, promptId);
    }
    for (const capability of workflow.requires?.capabilities ?? []) {
      checkCapability(`${path}.requires.capabilities`, capability);
    }

    const stageIds = new Set<string>();
    for (const stage of workflow.stages) {
      if (stageIds.has(stage.id)) {
        errors.push(`${path}.stages: duplicate stage id "${stage.id}"`);
      }
      stageIds.add(stage.id);

      if (stage.kind === 'tool' && stage.tool) {
        checkTool(`${path}.stages.${stage.id}.tool`, stage.tool);
      }
      if (stage.kind === 'llm' && stage.prompt) {
        checkPrompt(`${path}.stages.${stage.id}.prompt`, stage.prompt);
      }
      if (stage.kind === 'subworkflow' && stage.workflowId) {
        if (!workflows.has(stage.workflowId)) {
          errors.push(
            `${path}.stages.${stage.id}.workflowId: missing workflow "${stage.workflowId}"`
          );
        }
      }
      for (const skillId of stage.skills ?? []) {
        checkSkill(`${path}.stages.${stage.id}.skills`, skillId);
      }
    }

    for (const stageId of workflow.completion.requiredStages) {
      if (!stageIds.has(stageId)) {
        errors.push(`${path}.completion.requiredStages: unknown stage "${stageId}"`);
      }
    }
  }

  for (const skill of skills.values()) {
    for (const capability of skill.capabilities ?? []) {
      checkCapability(`skill "${skill.id}".capabilities`, capability);
    }
  }

  return { ok: errors.length === 0, errors };
}
