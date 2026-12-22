/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import type { PromptTemplateId } from '../../../../src/lib/backend/agentRegistryProtocol.ts';
import type { BackendStreamEvent } from '../../../../src/lib/backend/protocol.ts';
import type { EvalAssertion } from '../../../../src/lib/backend/evalProtocol.ts';
import { getRuntimeMode, isDevelopmentEnv } from '../../../config/runtimeEnv.ts';
import { createConcurrencyGuard } from '../../../config/urlSafety.ts';
import {
  deleteEvalCase,
  getEvalHistory,
  getEvalStoreLabel,
  getLastEvalRun,
  getPreviousEvalRun,
  isEvalSuiteRunning,
  listEvalCases,
  pinTraceAsEvalCase,
  runEvalSuite
} from './observability/evalSuite.ts';
import { AgentTraceRecorder, agentTraceStore } from './observability/traceStore.ts';
import {
  applyTaskProposalOutcome,
  createFlowLensTaskStageTracker,
  flowLensTaskStore
} from './observability/taskStore.ts';
import { createPythonProxyMiddleware } from './pythonProxyGateway.ts';
import {
  listPromptTemplates,
  resetPromptPolicy,
  updatePromptPolicy
} from '../../packs/flowlens/registry/promptRegistry.ts';
import {
  configureRegistryOverrideStore,
  getRegistryOverrideStoreLabel
} from '../../packs/flowlens/registry/overrideStore.ts';
import { createFlowLensRegistryOverrideFileStore } from './registryOverrideFileStore.ts';
import { getDefaultComfyKnowledge, reloadDefaultComfyKnowledge } from './knowledgeLoader.ts';
import { listSkills, resetSkill, updateSkill } from '../../packs/flowlens/registry/skillRegistry.ts';
import {
  FLOWLENS_AGENT_PRODUCT,
  listWorkflowCatalog,
  resolveWorkflowCatalogEntry
} from '../../packs/flowlens/registry/workflowRegistry.ts';
import { loadRegistryOverrides, saveRegistryOverrides } from '../../packs/flowlens/registry/overrideStore.ts';
import { flowLensReleaseStore } from './observability/releaseStore.ts';
import {
  configureFlowLensObservability,
  flowLensObservability
} from './observability/governanceObservability.ts';
import { resolveAgentRuntime } from './runtimeRegistry.ts';
import { listRegisteredToolsPublicMeta } from '../../packs/flowlens/tools/domainTools.ts';
import type { ExtendedWorkflowAssistRequest } from './types.ts';

function applyTaskStreamEvent(taskId: string, ev: BackendStreamEvent): void {
  flowLensTaskStore.updateTask(taskId, task => {
    if (ev.event === 'artifact') {
      const artifactTitle =
        'workflowName' in ev.artifact && typeof ev.artifact.workflowName === 'string'
          ? ev.artifact.workflowName
          : undefined;
      task.artifacts.push({
        kind: ev.artifact.kind,
        ...(artifactTitle ? { title: artifactTitle } : {})
      });
      return;
    }
    if (ev.event === 'proposal') {
      for (const action of ev.actions) {
        const existing = task.proposals.find(item => item.type === action.type);
        if (existing) {
          existing.count = (existing.count ?? 1) + 1;
        } else {
          task.proposals.push({ type: action.type, count: 1 });
        }
      }
      return;
    }
    if (ev.event === 'error') {
      task.error = { code: ev.code, message: ev.message };
      task.status = 'failed';
      return;
    }
    if (
      ev.event === 'done' &&
      task.status !== 'failed' &&
      task.status !== 'cancelled' &&
      task.status !== 'applied'
    ) {
      task.status = task.proposals.length > 0 ? 'awaiting_approval' : 'completed';
    }
  });
}

export function createAgentRouter(): express.Router {
  configureRegistryOverrideStore(createFlowLensRegistryOverrideFileStore());
  configureFlowLensObservability(flowLensReleaseStore.getObservabilityConfig());

  const router = express.Router();

  // Host-owned read-only catalog. Register before the Python proxy so the
  // catalog stays available regardless of the active agent runtime.
  router.get('/knowledge', (req, res) => {
    try {
      const catalog =
        req.query.refresh === '1'
          ? reloadDefaultComfyKnowledge()
          : getDefaultComfyKnowledge();
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        schemaVersion: catalog.schemaVersion,
        knowledgeVersion: catalog.knowledgeVersion,
        tasks: catalog.tasks.map(task => ({
          id: task.id,
          label: task.label,
          aliases: task.aliases,
          description: task.description
        })),
        models: catalog.models.map(model => ({
          id: model.id,
          family: model.family,
          displayName: model.displayName,
          aliases: model.aliases,
          unsupportedAliases: model.unsupportedAliases,
          tasks: model.tasks,
          requirements: model.requirements,
          provenance: model.provenance
        })),
        recipes: catalog.recipes.map(recipe => ({
          id: recipe.id,
          modelId: recipe.modelId,
          task: recipe.task,
          displayName: recipe.displayName,
          nodeCount: recipe.nodes.length,
          linkCount: recipe.links.length
        }))
      });
    } catch (error: unknown) {
      console.error('[comfy-knowledge] failed to serve catalog:', error);
      res.status(500).json({ error: '读取 ComfyUI 能力目录失败' });
    }
  });

  // When AGENT_RUNTIME=python-proxy is active, forward ALL assistant routes (profiles, registry,
  // prompts, skills, traces, evals, tasks) transparently to Python FastAPI with zero split-brain.
  router.use(createPythonProxyMiddleware('/api/v1/assistant'));

  router.get('/profiles', async (_req, res) => {
    try {
      const runtime = resolveAgentRuntime();
      const profiles = await runtime.listProfiles();
      res.json(profiles);
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '读取 Agent 配置失败'
      });
    }
  });

  // Canonical Prompt, Skill & Atomic Tool Registry API
  router.get('/registry', (_req, res) => {
    res.json({
      runtimeEnv: getRuntimeMode(),
      overrideStoreLabel: getRegistryOverrideStoreLabel(),
      product: FLOWLENS_AGENT_PRODUCT,
      workflows: listWorkflowCatalog(),
      prompts: listPromptTemplates(),
      skills: listSkills(),
      tools: listRegisteredToolsPublicMeta()
    });
  });

  // Durable Agent task state (workflow, stages, artifacts, proposals, errors).
  router.get('/tasks', (req, res) => {
    const rawLimit = Number(req.query.limit ?? 50);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(80, Math.floor(rawLimit)))
      : 50;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ tasks: flowLensTaskStore.listTasks(limit) });
  });

  router.get('/tasks/:taskId', (req, res) => {
    const task = flowLensTaskStore.getTask(req.params.taskId);
    if (!task) {
      res.status(404).json({ error: '未找到该 Agent 任务。' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(task);
  });

  // Product-side proposal application/undo writeback. Task status is derived
  // on the server from the recorded proposal outcomes.
  router.patch('/tasks/:taskId', (req, res) => {
    const body = req.body as
      | {
          status?: unknown;
          proposalResult?: {
            actionIndex?: unknown;
            type?: unknown;
            status?: unknown;
            message?: unknown;
          };
        }
      | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: '缺少合法的任务更新请求体。' });
      return;
    }
    if (body.status !== undefined) {
      res.status(400).json({ error: '任务状态由服务端根据提案结果推导，不接受直接修改。' });
      return;
    }

    const rawResult = body.proposalResult;
    const outcomeStatuses = new Set(['applied', 'undone', 'error']);
    if (
      !rawResult ||
      typeof rawResult !== 'object' ||
      typeof rawResult.actionIndex !== 'number' ||
      !Number.isInteger(rawResult.actionIndex) ||
      rawResult.actionIndex < 0 ||
      typeof rawResult.type !== 'string' ||
      !rawResult.type.trim() ||
      typeof rawResult.status !== 'string' ||
      !outcomeStatuses.has(rawResult.status)
    ) {
      res.status(400).json({ error: 'Proposal 结果格式无效。' });
      return;
    }

    const result = applyTaskProposalOutcome(flowLensTaskStore, req.params.taskId, {
      actionIndex: rawResult.actionIndex,
      type: rawResult.type,
      status: rawResult.status as 'applied' | 'undone' | 'error',
      ...(typeof rawResult.message === 'string'
        ? { message: rawResult.message }
        : {})
    });
    if (!result.ok) {
      const httpStatus =
        result.reason === 'not_found'
          ? 404
          : result.reason === 'invalid_state'
            ? 409
            : 400;
      res.status(httpStatus).json({ error: result.message });
      return;
    }
    flowLensObservability.recordAuditSafe({
      action: `proposal.${rawResult.status}`,
      resource: `task:${result.task.id}`,
      taskId: result.task.id,
      traceId: result.task.traceId ?? result.task.id,
      actor: req.get('x-flowlens-actor') || 'registry-api',
      ...(rawResult.status === 'applied'
        ? { decision: 'allow' as const }
        : rawResult.status === 'undone'
          ? { decision: 'deny' as const }
          : {}),
      details: {
        actionIndex: rawResult.actionIndex,
        type: rawResult.type,
        status: rawResult.status,
        taskStatus: result.task.status,
        ...(typeof rawResult.message === 'string' && rawResult.message
          ? { message: rawResult.message.slice(0, 300) }
          : {})
      }
    });
    res.json(result.task);
  });

  const canMutateRegistry = (): boolean =>
    isDevelopmentEnv() || process.env.FLOWLENS_ALLOW_REGISTRY_MUTATIONS === 'true';

  router.get('/releases', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(flowLensReleaseStore.getState());
  });

  router.post('/releases', (req, res) => {
    if (!canMutateRegistry()) {
      res.status(403).json({
        error: '生产环境默认锁定发布操作（如需开启请设置 FLOWLENS_ALLOW_REGISTRY_MUTATIONS=true）。'
      });
      return;
    }
    try {
      const body = req.body as { label?: unknown; createdBy?: unknown } | undefined;
      const release = flowLensReleaseStore.publish({
        product: FLOWLENS_AGENT_PRODUCT,
        workflows: listWorkflowCatalog(),
        prompts: listPromptTemplates(),
        skills: listSkills(),
        tools: listRegisteredToolsPublicMeta(),
        overrides: loadRegistryOverrides(),
        ...(typeof body?.label === 'string' ? { label: body.label } : {}),
        ...(typeof body?.createdBy === 'string' ? { createdBy: body.createdBy } : {})
      });
      flowLensObservability.recordAuditSafe({
        action: 'registry.release.publish',
        resource: `release:${release.id}`,
        actor: req.get('x-flowlens-actor') || 'registry-api',
        decision: 'allow',
        details: {
          releaseId: release.id,
          label: release.label,
          workflowCount: release.workflowCount,
          promptCount: release.promptCount,
          skillCount: release.skillCount,
          toolCount: release.toolCount
        }
      });
      res.status(201).json(flowLensReleaseStore.getState());
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '发布注册中心失败'
      });
    }
  });

  router.post('/releases/:releaseId/rollback', (req, res) => {
    if (!canMutateRegistry()) {
      res.status(403).json({
        error: '生产环境默认锁定版本回滚（如需开启请设置 FLOWLENS_ALLOW_REGISTRY_MUTATIONS=true）。'
      });
      return;
    }
    try {
      const rolled = flowLensReleaseStore.rollback(req.params.releaseId);
      saveRegistryOverrides(JSON.parse(JSON.stringify(rolled.snapshot.overrides)));
      flowLensObservability.recordAuditSafe({
        action: 'registry.release.rollback',
        resource: `release:${rolled.summary.id}`,
        actor: req.get('x-flowlens-actor') || 'registry-api',
        decision: 'allow',
        details: {
          releaseId: rolled.summary.id,
          label: rolled.summary.label,
          productVersion: rolled.summary.productVersion
        }
      });
      res.json({
        ...flowLensReleaseStore.getState(),
        rolledBackTo: rolled.summary.id
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '回滚注册中心失败';
      res.status(message.includes('未找到') ? 404 : 400).json({ error: message });
    }
  });

  router.get('/observability', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(flowLensObservability.getState());
  });

  router.put('/observability', (req, res) => {
    if (!canMutateRegistry()) {
      res.status(403).json({
        error: '生产环境默认锁定观测配置写入（如需开启请设置 FLOWLENS_ALLOW_REGISTRY_MUTATIONS=true）。'
      });
      return;
    }
    try {
      const body = req.body as
        | { config?: Record<string, unknown> }
        | Record<string, unknown>
        | undefined;
      const rawConfig =
        body && typeof body === 'object' && 'config' in body && body.config
          ? body.config
          : body;
      const saved = flowLensReleaseStore.saveObservabilityConfig(rawConfig ?? {});
      const applied = configureFlowLensObservability(saved);
      flowLensObservability.recordAuditSafe({
        action: 'observability.update',
        resource: 'observability:config',
        actor: req.get('x-flowlens-actor') || 'registry-api',
        decision: 'allow',
        details: {
          traceSamplingRate: applied.traceSamplingRate,
          traceMaxTraces: applied.traceMaxTraces,
          auditMaxRecords: applied.auditMaxRecords,
          redactedKeyCount: applied.redactedKeys.length,
          alertOnError: applied.alertOnError,
          latencyAlertMs: applied.latencyAlertMs
        }
      });
      res.json(flowLensObservability.getState());
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '保存观测配置失败'
      });
    }
  });

  router.get('/audit', (req, res) => {
    const rawLimit = Number(req.query.limit ?? 100);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(1000, Math.floor(rawLimit)))
      : 100;
    const readString = (key: string): string | undefined => {
      const value = req.query[key];
      return typeof value === 'string' && value.trim() ? value.trim() : undefined;
    };
    const productId = readString('productId');
    const taskId = readString('taskId');
    const traceId = readString('traceId');
    const actor = readString('actor');
    const action = readString('action');
    const resource = readString('resource');
    const decision = readString('decision');
    const since = readString('since');
    const until = readString('until');
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      records: flowLensObservability.listAudit({
        ...(productId ? { productId } : {}),
        ...(taskId ? { taskId } : {}),
        ...(traceId ? { traceId } : {}),
        ...(actor ? { actor } : {}),
        ...(action ? { action } : {}),
        ...(resource ? { resource } : {}),
        ...(decision ? { decision: decision as 'allow' | 'deny' | 'ask' } : {}),
        ...(since ? { since } : {}),
        ...(until ? { until } : {}),
        limit
      })
    });
  });

  let activeReplayCount = 0;
  const MAX_CONCURRENT_REPLAYS = 2;

  router.put('/prompts/:id', (req, res) => {
    if (!canMutateRegistry()) {
      res.status(403).json({
        error: '生产环境默认锁定提示词配置写入（如需开启请设置 FLOWLENS_ALLOW_REGISTRY_MUTATIONS=true）。'
      });
      return;
    }
    try {
      const id = req.params.id as PromptTemplateId;
      const body = req.body as { policy?: unknown } | undefined;
      if (!body || typeof body.policy !== 'string') {
        res.status(400).json({ error: '缺少合法的 policy 字符串字段。' });
        return;
      }
      const updated = updatePromptPolicy(id, body.policy);
      flowLensObservability.recordAuditSafe({
        action: 'prompt.update',
        resource: `prompt:${updated.id}`,
        actor: req.get('x-flowlens-actor') || 'registry-api',
        decision: 'allow',
        details: {
          promptId: updated.id,
          policyLength: updated.policy.length,
          isCustomized: updated.isCustomized
        }
      });
      res.json(updated);
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '更新提示词模板失败'
      });
    }
  });

  router.post('/prompts/:id/reset', (req, res) => {
    if (!canMutateRegistry()) {
      res.status(403).json({ error: '生产环境默认锁定提示词重置操作。' });
      return;
    }
    try {
      const id = req.params.id as PromptTemplateId;
      const restored = resetPromptPolicy(id);
      flowLensObservability.recordAuditSafe({
        action: 'prompt.reset',
        resource: `prompt:${restored.id}`,
        actor: req.get('x-flowlens-actor') || 'registry-api',
        decision: 'allow',
        details: { promptId: restored.id }
      });
      res.json(restored);
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '重置提示词模板失败'
      });
    }
  });

  router.put('/skills/:id', (req, res) => {
    if (!canMutateRegistry()) {
      res.status(403).json({
        error: '生产环境默认锁定 Skill 配置写入（如需开启请设置 FLOWLENS_ALLOW_REGISTRY_MUTATIONS=true）。'
      });
      return;
    }
    try {
      const id = req.params.id;
      const body = req.body as
        | { enabled?: unknown; instructions?: unknown; triggers?: unknown }
        | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: '请求体格式无效。' });
        return;
      }
      const updated = updateSkill(id, {
        ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
        ...(typeof body.instructions === 'string' ? { instructions: body.instructions } : {}),
        ...(Array.isArray(body.triggers)
          ? { triggers: body.triggers.filter((t): t is string => typeof t === 'string') }
          : {})
      });
      flowLensObservability.recordAuditSafe({
        action: 'skill.update',
        resource: `skill:${updated.id}`,
        actor: req.get('x-flowlens-actor') || 'registry-api',
        decision: 'allow',
        details: {
          skillId: updated.id,
          enabled: updated.enabled,
          triggerCount: updated.triggers.length,
          isCustomized: updated.isCustomized
        }
      });
      res.json(updated);
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '更新 Skill 失败'
      });
    }
  });

  router.post('/skills/:id/reset', (req, res) => {
    if (!canMutateRegistry()) {
      res.status(403).json({ error: '生产环境默认锁定 Skill 重置操作。' });
      return;
    }
    try {
      const restored = resetSkill(req.params.id);
      flowLensObservability.recordAuditSafe({
        action: 'skill.reset',
        resource: `skill:${restored.id}`,
        actor: req.get('x-flowlens-actor') || 'registry-api',
        decision: 'allow',
        details: { skillId: restored.id }
      });
      res.json(restored);
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '重置 Skill 失败'
      });
    }
  });

  // Development-only Agent Observability Endpoints (disabled in production)
  router.get('/traces', (_req, res) => {
    const enabled = isDevelopmentEnv();
    res.json({
      enabled,
      runtimeEnv: getRuntimeMode(),
      traces: enabled ? agentTraceStore.listTraces() : []
    });
  });

  router.get('/traces/stream', (req, res) => {
    if (!isDevelopmentEnv()) {
      res.status(403).json({
        error: 'Agent Trace 实时流仅在 NODE_ENV=development 开发环境启用。'
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');

    const unsubscribe = agentTraceStore.subscribe(ev => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(ev)}\n\n`);
      }
    });

    const keepaliveTimer = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(keepaliveTimer);
      unsubscribe();
      if (!res.writableEnded) {
        res.end();
      }
    });
  });

  router.delete('/traces', (_req, res) => {
    if (!isDevelopmentEnv()) {
      res.status(403).json({ error: '仅在开发环境可清空 Trace。' });
      return;
    }
    agentTraceStore.onClear();
    res.json({ cleared: true });
  });

  router.post('/traces/:traceId/replay', (req, res) => {
    if (!isDevelopmentEnv()) {
      res.status(403).json({ error: 'Trace 重放仅在开发环境启用。' });
      return;
    }
    if (activeReplayCount >= MAX_CONCURRENT_REPLAYS) {
      res.status(429).json({
        error: `当前已有 ${activeReplayCount} 个重放任务执行中，请等待完成后再发起重放。`
      });
      return;
    }
    const originalTraceId = req.params.traceId;
    const savedPayload = agentTraceStore.getReplayPayload(originalTraceId);
    if (!savedPayload) {
      res.status(404).json({ error: '未找到该 Trace 的可重放请求快照（可能已被清理或超出缓存上限）。' });
      return;
    }

    const runtime = resolveAgentRuntime();
    const replayedTraceId = `replay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const replayRequest: ExtendedWorkflowAssistRequest = {
      ...savedPayload,
      requestId: replayedTraceId
    };

    agentTraceStore.registerReplayPayload(replayedTraceId, replayRequest);
    const replayWorkflow = resolveWorkflowCatalogEntry(replayRequest);
    const trace = new AgentTraceRecorder({
      traceId: replayedTraceId,
      runtimeId: runtime.runtimeId,
      profileId: replayRequest.profileId || 'default',
      taskType: replayRequest.taskType,
      workflowId: replayRequest.workflowId,
      workflowName: replayRequest.snapshot?.workflowName,
      agentWorkflowId: replayWorkflow?.id,
      agentWorkflowName: replayWorkflow?.title,
      agentWorkflowVersion: replayWorkflow?.version,
      skillIds: replayWorkflow?.skills,
      promptIds: replayWorkflow?.prompts,
      userIntent: replayRequest.userIntent || '',
      providerId: replayRequest.llmPreference?.providerId,
      model: replayRequest.llmPreference?.model,
      catalogWorkflows: replayRequest.workspaceCatalog?.workflows.length || 0,
      catalogAssets: replayRequest.workspaceCatalog?.assets.length || 0,
      canReplay: true,
      replayedFromTraceId: originalTraceId
    });

    activeReplayCount += 1;
    const replayController = new AbortController();
    const replayTimer = setTimeout(() => replayController.abort(), 120_000);

    // Execute replay asynchronously so spans live-stream into Trace Workbench
    void (async () => {
      let sawErrorMessage: string | undefined;
      try {
        for await (const ev of runtime.executeTask({
          request: replayRequest,
          signal: replayController.signal,
          trace
        })) {
          trace.recordSseEvent(ev.event);
          if (ev.event === 'error') {
            sawErrorMessage = ev.message;
          }
        }
        trace.completeTrace(sawErrorMessage ? 'error' : 'completed', sawErrorMessage);
      } catch (err: unknown) {
        const errMsg = replayController.signal.aborted
          ? 'Trace 重放超时（>120s）'
          : err instanceof Error
          ? err.message
          : 'Trace 重放执行失败';
        trace.completeTrace('error', errMsg);
      } finally {
        clearTimeout(replayTimer);
        activeReplayCount = Math.max(0, activeReplayCount - 1);
      }
    })();

    res.status(202).json({
      replayedTraceId,
      originalTraceId
    });
  });

  // Development-only Trace-Replay Golden Eval Suite Endpoints
  router.get('/evals', (_req, res) => {
    const enabled = isDevelopmentEnv();
    res.json({
      enabled,
      runtimeEnv: getRuntimeMode(),
      storeLabel: getEvalStoreLabel(),
      isRunning: isEvalSuiteRunning(),
      cases: enabled ? listEvalCases() : [],
      lastRun: enabled ? getLastEvalRun() : null,
      previousRun: enabled ? getPreviousEvalRun() : null,
      history: enabled ? getEvalHistory() : []
    });
  });

  router.post('/evals/from-trace/:traceId', (req, res) => {
    if (!isDevelopmentEnv()) {
      res.status(403).json({ error: '回归评测用例仅在开发环境启用。' });
      return;
    }
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        name?: string;
        description?: string;
        assertions?: EvalAssertion[];
      };
      const created = pinTraceAsEvalCase(req.params.traceId, {
        name: typeof body.name === 'string' ? body.name : undefined,
        description: typeof body.description === 'string' ? body.description : undefined,
        assertions: Array.isArray(body.assertions) ? body.assertions : undefined
      });
      flowLensObservability.recordAuditSafe({
        action: 'eval.case.pin',
        resource: `eval_case:${created.id}`,
        traceId: req.params.traceId,
        actor: req.get('x-flowlens-actor') || 'registry-api',
        decision: 'allow',
        details: {
          caseId: created.id,
          workflowName: created.workflowName,
          assertionCount: created.assertions.length
        }
      });
      res.status(201).json(created);
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '固化回归用例失败'
      });
    }
  });

  router.delete('/evals/:id', (req, res) => {
    if (!isDevelopmentEnv()) {
      res.status(403).json({ error: '回归评测用例仅在开发环境启用。' });
      return;
    }
    try {
      const deleted = deleteEvalCase(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: '未找到该自定义回归用例（内置用例不可删除）。' });
        return;
      }
      flowLensObservability.recordAuditSafe({
        action: 'eval.case.delete',
        resource: `eval_case:${req.params.id}`,
        actor: req.get('x-flowlens-actor') || 'registry-api',
        decision: 'allow',
        details: { caseId: req.params.id }
      });
      res.json({ deleted: true, id: req.params.id });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : '删除回归用例失败'
      });
    }
  });

  router.post('/evals/run', async (req, res) => {
    if (!isDevelopmentEnv()) {
      res.status(403).json({ error: '回归评测仅在开发环境启用。' });
      return;
    }
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
        caseIds?: unknown;
      };
      const caseIds = Array.isArray(body.caseIds)
        ? body.caseIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        : undefined;
      const summary = await runEvalSuite(caseIds && caseIds.length > 0 ? { caseIds } : undefined);
      flowLensObservability.recordAuditSafe({
        action: 'eval.run',
        resource: `eval_run:${summary.runId}`,
        actor: req.get('x-flowlens-actor') || 'registry-api',
        decision: summary.failed === 0 ? 'allow' : 'deny',
        details: {
          runId: summary.runId,
          total: summary.total,
          passed: summary.passed,
          failed: summary.failed,
          totalDurationMs: summary.totalDurationMs,
          ...(summary.totalTokens !== undefined
            ? { totalTokens: summary.totalTokens }
            : {}),
          caseIds: summary.results.map(item => item.caseId)
        }
      });
      res.json(summary);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '执行回归评测失败';
      res.status(msg.includes('正在运行') ? 429 : 400).json({ error: msg });
    }
  });

  const tasksConcurrencyGuard = createConcurrencyGuard({
    maxConcurrent: 6,
    label: 'AI 副驾任务流'
  });

  router.post('/tasks', tasksConcurrencyGuard, async (req, res) => {
    const body = req.body as ExtendedWorkflowAssistRequest | undefined;
    if (!body || typeof body !== 'object' || typeof body.taskType !== 'string' || !body.taskType.trim()) {
      res.status(400).json({ error: '缺少合法的 taskType 请求参数' });
      return;
    }
    if (body.imageAttachments !== undefined) {
      if (!Array.isArray(body.imageAttachments)) {
        res.status(400).json({ error: 'imageAttachments 必须为图片数组' });
        return;
      }
      if (body.imageAttachments.length > 3) {
        res.status(400).json({ error: '单次视觉排障最多支持附加 3 张图片' });
        return;
      }
      const invalidAttachment = body.imageAttachments.find(
        att =>
          !att ||
          typeof att !== 'object' ||
          typeof att.dataUrl !== 'string' ||
          !/^data:image\/(png|jpeg|webp|gif);base64,/i.test(att.dataUrl.trim())
      );
      if (invalidAttachment) {
        res.status(400).json({ error: '图片附件格式不受支持，仅允许 PNG / JPEG / WebP / GIF。' });
        return;
      }
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    });

    const runtime = resolveAgentRuntime();
    const traceId = body.requestId || `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    agentTraceStore.registerReplayPayload(traceId, body);
    const agentWorkflow = resolveWorkflowCatalogEntry(body);
    const trace = new AgentTraceRecorder({
      traceId,
      runtimeId: runtime.runtimeId,
      profileId: body.profileId || 'default',
      taskType: body.taskType,
      workflowId: body.workflowId,
      workflowName: body.snapshot?.workflowName,
      agentWorkflowId: agentWorkflow?.id,
      agentWorkflowName: agentWorkflow?.title,
      agentWorkflowVersion: agentWorkflow?.version,
      skillIds: agentWorkflow?.skills,
      promptIds: agentWorkflow?.prompts,
      userIntent: body.userIntent || '',
      providerId: body.llmPreference?.providerId,
      model: body.llmPreference?.model,
      catalogWorkflows: body.workspaceCatalog?.workflows.length || 0,
      catalogAssets: body.workspaceCatalog?.assets.length || 0,
      canReplay: true
    });

    flowLensTaskStore.createTask({
      id: traceId,
      productId: FLOWLENS_AGENT_PRODUCT.id,
      workflowId: agentWorkflow?.id ?? body.taskType,
      workflowName: agentWorkflow?.title ?? body.taskType,
      workflowVersion: agentWorkflow?.version ?? '1.0.0',
      taskType: body.taskType,
      profileId: body.profileId || 'default',
      runtimeId: runtime.runtimeId,
      traceId,
      skillIds: agentWorkflow?.skills ?? [],
      promptIds: agentWorkflow?.prompts ?? [],
      stages: (agentWorkflow?.stages ?? []).map(stage => ({
        id: stage.id,
        title: stage.title
      })),
      inputSummary: {
        ...(body.workflowId ? { workflowId: body.workflowId } : {}),
        ...(body.userIntent ? { userIntent: body.userIntent.slice(0, 300) } : {}),
        selectedNodeCount: body.selectedNodeIds?.length ?? 0,
        attachedImageCount: body.imageAttachments?.length ?? 0
      },
      versions: {
        product: FLOWLENS_AGENT_PRODUCT.version,
        workflow: agentWorkflow?.version ?? '1.0.0'
      }
    });
    const taskTracker = createFlowLensTaskStageTracker(flowLensTaskStore, traceId);

    let sawErrorMessage: string | undefined;

    try {
      for await (const ev of runtime.executeTask({
        request: body,
        signal: controller.signal,
        trace,
        taskTracker
      })) {
        if (controller.signal.aborted) break;
        trace.recordSseEvent(ev.event);
        applyTaskStreamEvent(traceId, ev);
        if (ev.event === 'error') {
          sawErrorMessage = ev.message;
        }
        res.write(`data: ${JSON.stringify(ev)}\n\n`);
      }
      if (controller.signal.aborted) {
        trace.completeTrace('error', '客户端中止请求');
        flowLensTaskStore.updateTask(traceId, task => {
          if (task.status === 'running' || task.status === 'pending') {
            task.status = 'cancelled';
            task.error = { code: 'ABORTED', message: '客户端中止请求' };
          }
        });
      } else {
        trace.completeTrace(sawErrorMessage ? 'error' : 'completed', sawErrorMessage);
        flowLensTaskStore.updateTask(traceId, task => {
          if (task.status === 'running' || task.status === 'pending') {
            task.status = sawErrorMessage ? 'failed' : 'completed';
            if (sawErrorMessage && !task.error) {
              task.error = { code: 'AGENT_ERROR', message: sawErrorMessage };
            }
          }
        });
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : '服务端流式执行失败';
      trace.completeTrace('error', errMsg);
      flowLensTaskStore.updateTask(traceId, task => {
        if (task.status === 'running' || task.status === 'pending') {
          if (controller.signal.aborted) {
            task.status = 'cancelled';
            task.error = { code: 'ABORTED', message: '客户端中止请求' };
          } else {
            task.status = 'failed';
            task.error = { code: 'STREAM_FAILED', message: errMsg };
          }
        }
      });
      if (!controller.signal.aborted) {
        res.write(
          `data: ${JSON.stringify({
            event: 'error',
            code: 'STREAM_FAILED',
            message: errMsg
          })}\n\n`
        );
        res.write(
          `data: ${JSON.stringify({ event: 'done', requestId: traceId })}\n\n`
        );
      }
    } finally {
      res.end();
    }
  });

  return router;
}
