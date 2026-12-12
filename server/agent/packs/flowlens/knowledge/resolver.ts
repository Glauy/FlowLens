/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Product-agnostic resolution of a create-workflow intent against the
 * ComfyUI knowledge catalog. No synthesis or graph knowledge here.
 */

import {
  extractUnknownModelMention,
  extractUnsupportedModelVersionMention
} from './intentGuard.ts';
import { listModelsForTask } from './registry.ts';
import type {
  ComfyKnowledgeCatalog,
  ComfyKnowledgeTaskKind,
  ComfyModelProfile,
  ComfyModelSummary,
  ComfyTaskDefinition,
  ComfyTaskSummary,
  WorkflowResolution
} from './types.ts';

export interface ResolveWorkflowOptions {
  /**
   * Explicit product policy. Default is null: creation requires a model
   * selection instead of silently falling back to Flux.
   */
  defaultModelId?: string | null;
  /**
   * Explicit product policy for intents that do not mention a task.
   * Default is null: the resolver asks for a task instead of assuming t2i.
   */
  defaultTaskId?: ComfyKnowledgeTaskKind | null;
  /**
   * Canonical retry hint from a clickable error candidate. When present, the
   * selected model id wins over free-text model detection.
   */
  explicitModelId?: string | null;
  /**
   * Canonical retry hint from a clickable task candidate.
   */
  explicitTask?: string | null;
}

interface Match<T> {
  value: T;
  matchLength: number;
}

interface TaskDetection {
  match?: ComfyKnowledgeTaskKind;
  ambiguous: boolean;
  matches: ComfyKnowledgeTaskKind[];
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
): TaskDetection {
  let bestLength = 0;
  const matched = new Set<ComfyKnowledgeTaskKind>();

  for (const task of catalog.tasks) {
    for (const identifier of [task.id, task.label, ...task.aliases]) {
      if (!matchesAlias(intent, identifier)) continue;
      const length = normalize(identifier).length;
      if (length > bestLength) {
        bestLength = length;
        matched.clear();
        matched.add(task.id);
      } else if (length === bestLength) {
        matched.add(task.id);
      }
    }
  }

  const matches = [...matched];
  return {
    match: matches.length === 1 ? matches[0] : undefined,
    ambiguous: matches.length > 1,
    matches
  };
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
    for (const identifier of [model.id, model.displayName, ...model.aliases]) {
      if (!matchesAlias(intent, identifier)) continue;
      const length = normalize(identifier).length;
      if (!best || length > best.matchLength) {
        best = { value: model, matchLength: length };
        ambiguous = false;
      } else if (length === best.matchLength && best.value.id !== model.id) {
        ambiguous = true;
      }
    }
  }

  return { match: best, ambiguous };
}

interface UnsupportedAliasMatch<T> {
  value: T;
  mention: string;
  matchLength: number;
}

function detectUnsupportedModelAlias(
  intent: string,
  catalog: ComfyKnowledgeCatalog
): UnsupportedAliasMatch<ComfyModelProfile> | undefined {
  let best: UnsupportedAliasMatch<ComfyModelProfile> | undefined;
  for (const model of catalog.models) {
    for (const alias of model.unsupportedAliases ?? []) {
      if (!matchesAlias(intent, alias)) continue;
      const length = normalize(alias).length;
      if (!best || length > best.matchLength) {
        best = { value: model, mention: alias, matchLength: length };
      }
    }
  }
  return best;
}

function detectUnsupportedTaskAlias(
  intent: string,
  catalog: ComfyKnowledgeCatalog
): UnsupportedAliasMatch<ComfyTaskDefinition> | undefined {
  let best: UnsupportedAliasMatch<ComfyTaskDefinition> | undefined;
  for (const task of catalog.tasks) {
    for (const alias of task.unsupportedAliases ?? []) {
      if (!matchesAlias(intent, alias)) continue;
      const length = normalize(alias).length;
      if (!best || length > best.matchLength) {
        best = { value: task, mention: alias, matchLength: length };
      }
    }
  }
  return best;
}

function summarize(model: ComfyModelProfile): ComfyModelSummary {
  return {
    id: model.id,
    family: model.family,
    displayName: model.displayName,
    tasks: model.tasks
  };
}

function summarizeTask(task: ComfyTaskDefinition): ComfyTaskSummary {
  return { id: task.id, label: task.label };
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

function buildNeedsTask(
  model: ComfyModelProfile | undefined,
  tasks: ComfyTaskDefinition[],
  reason: 'unspecified' | 'ambiguous'
): WorkflowResolution {
  const candidates = tasks.map(summarizeTask);
  const labels = candidates.map(task => task.label).join('/') || '暂无';
  const target = model ? `「${model.displayName}」` : '';
  const subject = model ? `要使用${target}执行的受支持任务` : '受支持的任务';
  const intro =
    reason === 'ambiguous'
      ? `当前请求同时匹配了多个任务，无法确定${subject}，因此没有创建任何内容。`
      : `请指定${subject}，因此没有创建任何内容。`;

  return {
    status: 'needs_task',
    requestedModel: model ? summarize(model) : undefined,
    candidates,
    message: [
      intro,
      '',
      model
        ? `该模型支持：${labels}。`
        : `当前支持：${labels}。`,
      '',
      '系统不会自动套用默认任务。'
    ].join('\n')
  };
}

function candidatesForTask(
  catalog: ComfyKnowledgeCatalog,
  task: ComfyKnowledgeTaskKind | undefined
): ComfyModelSummary[] {
  return (task ? listModelsForTask(catalog, task) : [...catalog.models]).map(summarize);
}

function unsupportedModelMessage(
  model: ComfyModelProfile,
  mention: string,
  catalog: ComfyKnowledgeCatalog,
  taskName: string
): string {
  return [
    `当前能力目录仅支持「${model.displayName}」，未收录「${mention}」，因此没有创建任何内容。`,
    '',
    `已支持：${allCapabilities(catalog)}。`,
    '',
    taskName
      ? `如需「${taskName}」，请改用已支持的模型或版本后重试。`
      : '请改用已支持的模型或版本后重试。'
  ].join('\n');
}

export function resolveWorkflowIntent(
  intent: string,
  catalog: ComfyKnowledgeCatalog,
  options: ResolveWorkflowOptions = {}
): WorkflowResolution {
  const text = intent.trim();
  const taskDetection = detectTask(text, catalog);
  const detection = detectModel(text, catalog);

  const explicitModelId = options.explicitModelId?.trim() || undefined;
  const explicitModel = explicitModelId
    ? catalog.modelById.get(explicitModelId)
    : undefined;
  const explicitTaskValue = options.explicitTask?.trim() || undefined;
  const explicitTask =
    explicitTaskValue &&
    catalog.taskById.has(explicitTaskValue as ComfyKnowledgeTaskKind)
      ? (explicitTaskValue as ComfyKnowledgeTaskKind)
      : undefined;

  if (explicitModelId && !explicitModel) {
    const task = explicitTask ?? taskDetection.match;
    return {
      status: 'unsupported',
      code: 'UNKNOWN_MODEL',
      task,
      requestedModel: explicitModelId,
      candidates: candidatesForTask(catalog, task),
      message: [
        `当前能力目录未收录模型 ID「${explicitModelId}」，因此没有创建任何内容。`,
        '',
        `已支持：${allCapabilities(catalog)}。`,
        '',
        '请重新选择已支持的模型后重试。'
      ].join('\n')
    };
  }

  if (explicitTaskValue && !explicitTask) {
    return {
      status: 'unsupported',
      code: 'UNSUPPORTED_TASK',
      candidates: candidatesForTask(catalog, undefined),
      message: [
        `当前能力目录不支持任务「${explicitTaskValue}」，因此没有创建任何内容。`,
        '',
        `当前支持：${catalog.tasks.map(task => task.label).join('/')}。`,
        '',
        '请重新选择受支持的任务后重试。'
      ].join('\n')
    };
  }

  const model = explicitModel ?? detection.match?.value;

  if (!explicitModelId) {
    const unsupportedModel = detectUnsupportedModelAlias(text, catalog);
    if (unsupportedModel) {
      const task = taskDetection.match;
      return {
        status: 'unsupported',
        code: 'UNSUPPORTED_MODEL_VARIANT',
        task,
        requestedModel: unsupportedModel.mention,
        candidates: candidatesForTask(catalog, task),
        message: unsupportedModelMessage(
          unsupportedModel.value,
          unsupportedModel.mention,
          catalog,
          task ? taskLabel(catalog, task) : ''
        )
      };
    }

    const versionMismatch = extractUnsupportedModelVersionMention(text, catalog);
    if (versionMismatch) {
      const task = taskDetection.match;
      return {
        status: 'unsupported',
        code: 'UNSUPPORTED_MODEL_VERSION',
        task,
        requestedModel: versionMismatch.mention,
        candidates: candidatesForTask(catalog, task),
        message: unsupportedModelMessage(
          versionMismatch.model,
          versionMismatch.mention,
          catalog,
          task ? taskLabel(catalog, task) : ''
        )
      };
    }
  }

  if (!explicitTask) {
    const unsupportedTask = detectUnsupportedTaskAlias(text, catalog);
    if (unsupportedTask) {
      const taskDefinition = unsupportedTask.value;
      const candidates = listModelsForTask(catalog, taskDefinition.id).map(summarize);
      return {
        status: 'unsupported',
        code: 'UNSUPPORTED_TASK_VARIANT',
        task: taskDefinition.id,
        requestedModel: model?.displayName,
        candidates,
        message: [
          `当前能力目录不支持「${unsupportedTask.mention}」，仅支持「${taskDefinition.label}」，因此没有创建任何内容。`,
          '',
          model
            ? `当前模型「${model.displayName}」支持：${model.tasks
                .map(item => taskLabel(catalog, item))
                .join('/')}。`
            : '',
          `支持「${taskDefinition.label}」的模型：${
            candidates.map(item => item.displayName).join('、') || '暂无'
          }。`
        ]
          .filter(Boolean)
          .join('\n')
      };
    }
  }

  if (!explicitTask && taskDetection.ambiguous) {
    const matchedTasks = taskDetection.matches
      .map(id => catalog.taskById.get(id))
      .filter((task): task is ComfyTaskDefinition => Boolean(task));
    const allowed = model
      ? matchedTasks.filter(task => model.tasks.includes(task.id))
      : matchedTasks;
    return buildNeedsTask(
      model,
      allowed.length > 0 ? allowed : matchedTasks,
      'ambiguous'
    );
  }

  if (!explicitModel && detection.ambiguous) {
    const task = explicitTask ?? taskDetection.match;
    return {
      status: 'unsupported',
      code: 'AMBIGUOUS_MODEL',
      task,
      candidates: candidatesForTask(catalog, task),
      message: [
        `当前请求同时匹配了多个模型，无法确定要创建哪一个，因此没有创建任何内容。`,
        '',
        `可用模型：${candidatesForTask(catalog, task)
          .map(item => item.displayName)
          .join('、') || '暂无'}。`,
        '',
        '请明确指定一个模型后重试。'
      ].join('\n')
    };
  }

  let task = explicitTask ?? taskDetection.match;
  if (
    !explicitTask &&
    !task &&
    options.defaultTaskId &&
    catalog.taskById.has(options.defaultTaskId) &&
    (!model || model.tasks.includes(options.defaultTaskId))
  ) {
    task = options.defaultTaskId;
  }

  if (!task) {
    const tasks = model
      ? catalog.tasks.filter(item => model.tasks.includes(item.id))
      : [...catalog.tasks];
    return buildNeedsTask(model, tasks, 'unspecified');
  }

  const taskName = taskLabel(catalog, task);

  if (model) {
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

  const unknownModel = explicitModelId ? undefined : extractUnknownModelMention(text, catalog);
  if (unknownModel) {
    return {
      status: 'unsupported',
      code: 'UNKNOWN_MODEL',
      task,
      requestedModel: unknownModel,
      candidates: candidatesForTask(catalog, task),
      message: [
        `当前规则模板暂不支持「${unknownModel}」工作流，因此没有创建任何内容。`,
        '',
        `已支持：${allCapabilities(catalog)}。`,
        '',
        '请改用已支持的模型与任务组合，或在配置服务端大模型后使用自由生成。'
      ].join('\n')
    };
  }

  if (!explicitModelId && options.defaultModelId) {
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
