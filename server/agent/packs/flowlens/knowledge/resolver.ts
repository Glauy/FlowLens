/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Product-agnostic resolution of a create-workflow intent against the
 * ComfyUI knowledge catalog. No synthesis or graph knowledge here.
 */

import { extractUnknownModelMention } from './intentGuard.ts';
import { listModelsForTask } from './registry.ts';
import type {
  ComfyKnowledgeCatalog,
  ComfyKnowledgeTaskKind,
  ComfyModelProfile,
  ComfyModelSummary,
  WorkflowResolution
} from './types.ts';

export interface ResolveWorkflowOptions {
  /**
   * Explicit product policy. Default is null: creation requires a model
   * selection instead of silently falling back to Flux.
   */
  defaultModelId?: string | null;
}

interface Match<T> {
  value: T;
  aliasLength: number;
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesAlias(intent: string, alias: string): boolean {
  const normalizedAlias = normalize(alias);
  if (!normalizedAlias) return false;

  if (!/^[a-z0-9 ._-]+$/.test(normalizedAlias)) {
    return normalize(intent).includes(normalizedAlias);
  }

  const pattern = new RegExp(
    `(^|[^a-z0-9])${escapeRegExp(normalizedAlias)}(?=$|[^a-z0-9])`,
    'i'
  );
  return pattern.test(normalize(intent));
}

function detectTask(
  intent: string,
  catalog: ComfyKnowledgeCatalog
): ComfyKnowledgeTaskKind {
  let best: Match<ComfyKnowledgeTaskKind> | undefined;
  for (const task of catalog.tasks) {
    for (const alias of task.aliases) {
      if (!matchesAlias(intent, alias)) continue;
      const length = normalize(alias).length;
      if (!best || length > best.aliasLength) {
        best = { value: task.id, aliasLength: length };
      }
    }
  }
  return best?.value ?? 't2i';
}

interface ModelDetection {
  match?: Match<ComfyModelProfile>;
  ambiguous: boolean;
}

function detectModel(
  intent: string,
  catalog: ComfyKnowledgeCatalog
): ModelDetection {
  let best: Match<ComfyModelProfile> | undefined;
  let ambiguous = false;

  for (const model of catalog.models) {
    for (const alias of model.aliases) {
      if (!matchesAlias(intent, alias)) continue;
      const length = normalize(alias).length;
      if (!best || length > best.aliasLength) {
        best = { value: model, aliasLength: length };
        ambiguous = false;
      } else if (length === best.aliasLength && best.value.id !== model.id) {
        ambiguous = true;
      }
    }
  }

  return { match: best, ambiguous };
}

function summarize(model: ComfyModelProfile): ComfyModelSummary {
  return {
    id: model.id,
    family: model.family,
    displayName: model.displayName,
    tasks: model.tasks
  };
}

function taskLabel(catalog: ComfyKnowledgeCatalog, task: ComfyKnowledgeTaskKind): string {
  return catalog.taskById.get(task)?.label ?? task;
}

function modelCapabilities(
  catalog: ComfyKnowledgeCatalog,
  model: ComfyModelProfile
): string {
  const tasks = model.tasks
    .map(task => taskLabel(catalog, task))
    .join('/');
  return `${model.displayName}（${tasks}）`;
}

function allCapabilities(catalog: ComfyKnowledgeCatalog): string {
  return catalog.models
    .map(model => modelCapabilities(catalog, model))
    .join('、');
}

export function resolveWorkflowIntent(
  intent: string,
  catalog: ComfyKnowledgeCatalog,
  options: ResolveWorkflowOptions = {}
): WorkflowResolution {
  const task = detectTask(intent, catalog);
  const detection = detectModel(intent, catalog);
  const taskName = taskLabel(catalog, task);

  if (detection.ambiguous) {
    return {
      status: 'unsupported',
      code: 'AMBIGUOUS_MODEL',
      task,
      candidates: listModelsForTask(catalog, task).map(summarize),
      message: [
        `当前请求同时匹配了多个模型，无法确定要创建哪一个，因此没有创建任何内容。`,
        '',
        `可用模型：${listModelsForTask(catalog, task)
          .map(model => model.displayName)
          .join('、') || '暂无'}。`,
        '',
        '请明确指定一个模型后重试。'
      ].join('\n')
    };
  }

  if (detection.match) {
    const model = detection.match.value;
    if (!model.tasks.includes(task)) {
      return {
        status: 'unsupported',
        code: 'UNSUPPORTED_TASK',
        task,
        requestedModel: model.displayName,
        candidates: listModelsForTask(catalog, task).map(summarize),
        message: [
          `当前模型「${model.displayName}」不支持「${taskName}」任务，因此没有创建任何内容。`,
          '',
          `该模型支持：${model.tasks.map(item => taskLabel(catalog, item)).join('/')}。`,
          '',
          `支持「${taskName}」的模型：${listModelsForTask(catalog, task)
            .map(item => item.displayName)
            .join('、') || '暂无'}。`
        ].join('\n')
      };
    }

    return { status: 'ready', model, task };
  }

  const unknownModel = extractUnknownModelMention(intent, catalog);
  if (unknownModel) {
    return {
      status: 'unsupported',
      code: 'UNKNOWN_MODEL',
      task,
      requestedModel: unknownModel,
      candidates: listModelsForTask(catalog, task).map(summarize),
      message: [
        `当前规则模板暂不支持「${unknownModel}」工作流，因此没有创建任何内容。`,
        '',
        `已支持：${allCapabilities(catalog)}。`,
        '',
        '请改用已支持的模型与任务组合，或在配置服务端大模型后使用自由生成。'
      ].join('\n')
    };
  }

  if (options.defaultModelId) {
    const defaultModel = catalog.modelById.get(options.defaultModelId);
    if (defaultModel && defaultModel.tasks.includes(task)) {
      return { status: 'ready', model: defaultModel, task };
    }
  }

  const candidates = listModelsForTask(catalog, task).map(summarize);
  return {
    status: 'needs_model',
    task,
    candidates,
    message: [
      `请指定要用于「${taskName}」的模型，因此没有创建任何内容。`,
      '',
      `可用模型：${candidates.map(item => item.displayName).join('、') || '暂无'}。`,
      '',
      '你也可以在配置服务端大模型后使用自由生成。'
    ].join('\n')
  };
}
