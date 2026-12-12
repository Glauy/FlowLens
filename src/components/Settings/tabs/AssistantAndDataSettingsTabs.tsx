/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  AlertCircle,
  Boxes,
  Check,
  Cpu,
  Download,
  FileCode2,
  RotateCcw,
  Upload
} from 'lucide-react';
import type { BackendAgentProfile } from '../../../lib/backend';
import type { ComfyUiStatusPayload } from '../../../lib/backend/comfyUiClient';
import type {
  LlmProviderId,
  LlmProviderPublicInfo
} from '../../../lib/llm/workflowLlmClient';
import type { WorkspacePreferences } from '../../../lib/preferences';
import type {
  ActiveStorageModeInfo,
  SystemCapabilitiesResponse
} from '../../../lib/storage';

interface AssistantSettingsTabProps {
  preferences: WorkspacePreferences;
  updatePreferences: (patch: Partial<WorkspacePreferences>) => void;
  profiles: BackendAgentProfile[];
  systemCaps: SystemCapabilitiesResponse | null;
  llmProviders: LlmProviderPublicInfo[];
  llmLoading: boolean;
  llmError: string | null;
  selectedProviderId: LlmProviderId | '';
  selectedModel: string;
  activeProviderMeta?: LlmProviderPublicInfo;
  onSelectProvider: (provider: LlmProviderPublicInfo) => void;
  onSelectModel: (modelId: string) => void;
  onOpenRegistry: () => void;
  onOpenKnowledge: () => void;
  knowledgeTriggerRef?: React.RefObject<HTMLButtonElement | null>;
  comfyUrlDraft: string;
  onChangeComfyUrlDraft: (val: string) => void;
  comfyProbeLoading: boolean;
  comfyProbeResult: ComfyUiStatusPayload | null;
  onTestComfyUi: () => void;
}

export const AssistantSettingsTab: React.FC<AssistantSettingsTabProps> = ({
  preferences,
  updatePreferences,
  profiles,
  systemCaps,
  llmProviders,
  llmLoading,
  llmError,
  selectedProviderId,
  selectedModel,
  activeProviderMeta,
  onSelectProvider,
  onSelectModel,
  onOpenRegistry,
  onOpenKnowledge,
  knowledgeTriggerRef,
  comfyUrlDraft,
  onChangeComfyUrlDraft,
  comfyProbeLoading,
  comfyProbeResult,
  onTestComfyUi
}) => {
  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <label className="flex items-center justify-between gap-4 p-3.5 rounded-lg border border-border-base bg-surface-card cursor-pointer hover:border-border-strong transition-colors">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-text-strong">
              启用 AI 副驾（全局可拖拽悬浮窗）
            </div>
            <div className="text-[11px] text-text-muted mt-0.5 leading-relaxed">
              关闭时不占用顶部栏或页面空间；开启后将在工作流库与画布中以自由拖拽悬浮窗呈现（支持快捷键 ⌘J）。
            </div>
          </div>
          <input
            type="checkbox"
            checked={Boolean(preferences.enableAssistant)}
            onChange={e => updatePreferences({ enableAssistant: e.target.checked })}
            className="w-4 h-4 rounded-sm accent-[var(--color-primary-base)] cursor-pointer shrink-0"
          />
        </label>

        <div>
          <h3 className="text-xs font-semibold text-text-strong">AI 副驾行为默认</h3>
          <p className="text-[11px] text-text-muted mt-0.5">
            决定副驾打开时的初始人格角色与操作提案执行权限
          </p>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-text-strong">默认助手引擎档位</div>
            <div className="text-[11px] text-text-muted">
              新会话打开智能助手抽屉时默认选中的角色配置
            </div>
          </div>
          <select
            value={
              profiles.some(p => p.id === preferences.defaultAssistantProfileId)
                ? preferences.defaultAssistantProfileId
                : profiles.find(p => p.isDefault)?.id ||
                  profiles[0]?.id ||
                  preferences.defaultAssistantProfileId
            }
            onChange={e => updatePreferences({ defaultAssistantProfileId: e.target.value })}
            className="h-8 max-w-[230px] px-2.5 bg-surface-card border border-border-base rounded-md text-xs text-text-strong outline-none focus:border-primary-border cursor-pointer"
          >
            {profiles.length > 0 ? (
              profiles.map(p => (
                <option key={p.id} value={p.id}>
                  {p.displayName}
                </option>
              ))
            ) : (
              <>
                <option value="pi-comfy-copilot">Pi 工作流工程副驾</option>
                <option value="fast-structured-agent">快速结构化分析助手</option>
              </>
            )}
          </select>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-text-strong">提案默认执行策略</div>
            <div className="text-[11px] text-text-muted">
              AI 提出写回画布、修改参数或更新标签时的确认机制
            </div>
          </div>
          <div className="flex items-center bg-surface-sunken border border-border-subtle rounded-md p-0.5 text-xs shrink-0">
            <button
              type="button"
              onClick={() => updatePreferences({ defaultExecutionMode: 'confirm' })}
              className={`h-7 px-3 rounded-sm font-medium transition-colors cursor-pointer ${
                preferences.defaultExecutionMode === 'confirm'
                  ? 'bg-surface-card text-text-strong shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
            >
              预览确认
            </button>
            <button
              type="button"
              onClick={() => updatePreferences({ defaultExecutionMode: 'auto' })}
              className={`h-7 px-3 rounded-sm font-medium transition-colors cursor-pointer ${
                preferences.defaultExecutionMode === 'auto'
                  ? 'bg-surface-card text-text-strong shadow-card'
                  : 'text-text-muted hover:text-text-strong'
              }`}
            >
              自动应用
            </button>
          </div>
        </div>

        <div className="p-3 rounded-lg border border-border-base bg-surface-card flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-text-strong">服务端 Agent 运行时</div>
            <div className="text-[11px] text-text-muted mt-0.5 truncate">
              {systemCaps?.agent
                ? `活跃引擎：${systemCaps.agent.activeRuntime} · 可用：${systemCaps.agent.availableRuntimes.join(' / ')} · 默认提供方：${systemCaps.agent.defaultLlmProvider}`
                : '由服务端环境变量 AGENT_RUNTIME 统一托管（Pi / OpenCode / Python FastAPI）'}
            </div>
          </div>
          <span
            className={`text-[11px] font-medium shrink-0 max-w-[300px] truncate ${
              systemCaps?.agent?.llmReady ? 'text-status-success-text' : 'text-status-warning-text'
            }`}
            title={
              systemCaps?.agent?.llmReady
                ? '运行时已就绪'
                : systemCaps?.agent?.llmReadyReason || undefined
            }
          >
            {systemCaps?.agent?.llmReady
              ? '运行时已就绪'
              : systemCaps?.agent?.llmReadyReason
              ? systemCaps.agent.llmReadyReason
              : systemCaps?.agent?.activeRuntime === 'opencode'
              ? 'OpenCode 未就绪（图谱工具链可用）'
              : systemCaps?.agent?.activeRuntime === 'python-proxy'
              ? 'Python 网关未就绪'
              : 'LLM 未配置'}
          </span>
        </div>

        <div className="p-3 rounded-lg border border-border-base bg-surface-card flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-text-strong flex items-center gap-1.5">
              <FileCode2 className="w-3.5 h-3.5 text-primary-text shrink-0" />
              <span>Agent 工作流、系统提示词、领域 Skill 与原子工具</span>
            </div>
            <div className="text-[11px] text-text-muted mt-0.5 leading-relaxed">
              查看底层只读协议契约，在线编辑业务提示词策略与 ComfyUI 领域 Skill（含触发词与 SOP），支持热生效与一键恢复默认。
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenRegistry}
            className="h-8 px-3 rounded-md border border-border-base bg-surface-canvas hover:bg-state-hover hover:border-border-strong text-xs font-medium text-text-strong transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            打开治理中心
          </button>
        </div>

        <div className="p-3 rounded-lg border border-border-base bg-surface-card flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-text-strong flex items-center gap-1.5">
              <Boxes className="w-3.5 h-3.5 text-primary-text shrink-0" />
              <span>ComfyUI 能力目录</span>
            </div>
            <div className="text-[11px] text-text-muted mt-0.5 leading-relaxed">
              查看当前支持的模型、任务矩阵、必需模型文件与 Custom Nodes，以及每份工作流配方的节点与连线规模。
            </div>
          </div>
          <button
            type="button"
            ref={knowledgeTriggerRef}
            onClick={onOpenKnowledge}
            className="h-8 px-3 rounded-md border border-border-base bg-surface-canvas hover:bg-state-hover hover:border-border-strong text-xs font-medium text-text-strong transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            查看能力目录
          </button>
        </div>
      </section>

      <div className="border-t border-border-subtle" />

      <section className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold text-text-strong flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-primary-text" />
              <span>服务端大模型与提供商（实时读取）</span>
            </h3>
            <p className="text-[11px] text-text-muted mt-0.5 leading-relaxed">
              提供方列表、模型目录与 API 密钥均完全由服务端托管，浏览器不存储任何凭证。此处仅选择当前会话优先路由的服务端提供商与模型。
            </p>
          </div>
        </div>

        {llmLoading ? (
          <div className="py-8 text-center text-xs text-text-muted border border-border-subtle rounded-lg bg-surface-card">
            正在读取服务端可用模型列表...
          </div>
        ) : llmError ? (
          <div className="p-3 rounded-lg border border-status-warning-border bg-status-warning-soft text-xs text-status-warning-text flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{llmError}</span>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {llmProviders.map(prov => {
                const isSelected = prov.id === selectedProviderId;
                return (
                  <button
                    key={prov.id}
                    type="button"
                    onClick={() => onSelectProvider(prov)}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                      isSelected
                        ? 'bg-primary-soft/60 border-primary-border'
                        : 'bg-surface-card border-border-base hover:border-border-strong'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 w-full">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-semibold text-text-strong truncate">
                          {prov.displayName.replace(' (默认)', '')}
                        </span>
                        {prov.isDefault && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-sm bg-surface-sunken text-text-muted shrink-0">
                            服务端默认
                          </span>
                        )}
                      </div>
                      {isSelected && <Check className="w-3.5 h-3.5 text-primary-text shrink-0" />}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono text-text-subtle truncate">{prov.protocol}</span>
                      <span
                        className={`font-medium shrink-0 ${
                          prov.configured ? 'text-status-success-text' : 'text-text-subtle'
                        }`}
                      >
                        {prov.configured ? '服务端已就绪' : `待配置 ${prov.envKeyName}`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {activeProviderMeta && (
              <div className="flex items-center justify-between gap-4 p-3 rounded-lg border border-border-base bg-surface-sunken/50">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-text-strong">
                    默认推理模型 ({activeProviderMeta.displayName.replace(' (默认)', '')})
                  </div>
                  <div className="text-[11px] text-text-muted mt-0.5 truncate">
                    {activeProviderMeta.configured
                      ? '服务端凭证校验通过，画布与全局将同步使用此默认模型'
                      : `需在运行环境的 Secrets / .env 中设置 ${activeProviderMeta.envKeyName} 后生效`}
                  </div>
                </div>

                <select
                  value={selectedModel || activeProviderMeta.defaultModel}
                  onChange={e => onSelectModel(e.target.value)}
                  className="h-8 max-w-[260px] px-2.5 bg-surface-card border border-border-base rounded-md text-xs text-text-strong outline-none focus:border-primary-border cursor-pointer shrink-0"
                >
                  {activeProviderMeta.models.map(m => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}
      </section>

      <div className="border-t border-border-subtle" />

      <section className="space-y-3">
        <div>
          <h3 className="text-xs font-semibold text-text-strong">本机 ComfyUI 环境连接（可选）</h3>
          <p className="text-[11px] text-text-muted mt-0.5">
            配置本机或局域网运行中的 ComfyUI 地址（只读访问 /object_info 与 /system_stats），用于精准核验缺失节点与模型权重。
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="url"
            value={comfyUrlDraft}
            onChange={e => onChangeComfyUrlDraft(e.target.value)}
            onBlur={() => updatePreferences({ comfyUiUrl: comfyUrlDraft.trim() })}
            placeholder="例如：http://127.0.0.1:8188"
            className="flex-1 h-8 px-2.5 bg-surface-card border border-border-base focus:border-primary-border rounded-md text-xs font-mono text-text-strong outline-none"
          />
          <button
            type="button"
            onClick={onTestComfyUi}
            disabled={comfyProbeLoading}
            className="h-8 px-3 rounded-md bg-surface-card hover:bg-state-hover border border-border-base hover:border-border-strong text-xs font-medium text-text-strong transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            {comfyProbeLoading ? '探测中...' : '测试连接'}
          </button>
        </div>

        {comfyProbeResult && (
          <div
            className={`p-2.5 rounded-lg border text-[11px] leading-relaxed ${
              comfyProbeResult.connected
                ? 'bg-status-success-soft border-status-success-border text-status-success-text'
                : 'bg-surface-sunken border-border-base text-text-muted'
            }`}
          >
            {comfyProbeResult.connected ? (
              <div className="space-y-0.5">
                <div className="font-medium">
                  已连接 {comfyProbeResult.baseUrl} · 已安装 {comfyProbeResult.installedNodeCount} 类节点
                </div>
                {comfyProbeResult.deviceSummary && (
                  <div className="opacity-85">设备：{comfyProbeResult.deviceSummary}</div>
                )}
              </div>
            ) : (
              <div>{comfyProbeResult.error || '暂未连接到本机 ComfyUI 服务'}</div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};

interface DataBackupSettingsTabProps {
  systemCaps: SystemCapabilitiesResponse | null;
  storageModeInfo: ActiveStorageModeInfo | null;
  backupStatus: { kind: 'success' | 'error'; text: string } | null;
  importInputRef: React.RefObject<HTMLInputElement | null>;
  onExportBackup: () => void;
  onImportBackup: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onResetAllPreferences: () => void;
}

export const DataBackupSettingsTab: React.FC<DataBackupSettingsTabProps> = ({
  systemCaps,
  storageModeInfo,
  backupStatus,
  importInputRef,
  onExportBackup,
  onImportBackup,
  onResetAllPreferences
}) => {
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div>
          <h3 className="text-xs font-semibold text-text-strong">存储架构与工作区引擎</h3>
          {(() => {
            const configured = Boolean(systemCaps?.storage?.configured);
            const sourceLabel: Record<string, string> = {
              'server-workspace':
                systemCaps?.storage.workspaceSource === 'default'
                  ? '未设置 FLOWLENS_WORKSPACE_DIR，使用默认开发工作区 .flowlens-dev/workspace'
                  : '服务端已配置 FLOWLENS_WORKSPACE_DIR，使用服务端 SQLite',
              'server-unconfigured': '服务端工作区路径无效或不可用',
              'server-unreachable': '无法连接服务端能力探测'
            };
            const workspaceDir =
              systemCaps?.storage.workspaceDir ||
              storageModeInfo?.serverCapabilities?.storage.workspaceDir ||
              '';
            const warning = storageModeInfo?.warning || null;

            return (
              <div className="mt-2 rounded-lg border border-border-base bg-surface-card overflow-hidden">
                <div className="p-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-text-strong">
                      服务端 SQLite + 真实工作区目录
                    </div>
                    <div className="text-[11px] text-text-muted mt-1 leading-relaxed">
                      工作流、素材、笔记、布局与版本全部由服务端进程维护；浏览器只是客户端，不再使用浏览器 IndexedDB 存储。
                    </div>
                    <div className="text-[11px] text-text-subtle mt-1">
                      判定依据：{sourceLabel[storageModeInfo?.source || ''] || '正在解析服务端存储能力...'}
                    </div>
                    <div className="text-[11px] text-text-muted mt-1 break-all font-mono">
                      {workspaceDir || '服务端未返回工作区路径'}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-semibold shrink-0 px-2 py-1 rounded-md border ${
                      configured
                        ? 'text-primary-text bg-primary-soft border-primary-border'
                        : 'text-status-warning-text bg-status-warning-soft border-status-warning-border'
                    }`}
                  >
                    {configured ? 'SQLite' : '不可用'}
                  </span>
                </div>

                {warning && (
                  <div className="px-3 py-2 border-t border-status-warning-border bg-status-warning-soft text-[11px] text-status-warning-text leading-relaxed flex items-start gap-2">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span className="flex-1">{warning}</span>
                  </div>
                )}

                <div className="px-3 py-2 border-t border-border-subtle bg-surface-sunken/50 flex items-center justify-between gap-3">
                  <span className="text-[10.5px] text-text-subtle leading-relaxed">
                    浏览器 IndexedDB 为历史版本存储，已停用；旧浏览器数据不会自动迁移到服务端。
                  </span>
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="shrink-0 h-7 px-2.5 rounded-md border border-border-base bg-surface-card hover:bg-state-hover text-[11px] text-text-base inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="重新读取服务端 capabilities"
                  >
                    <RotateCcw className="w-3 h-3" />
                    刷新并重新探测
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      </section>

      <div className="border-t border-border-subtle" />

      <section className="space-y-3">
        <div>
          <h3 className="text-xs font-semibold text-text-strong">工作流与素材全量备份</h3>
          <p className="text-[11px] text-text-muted mt-0.5 leading-relaxed">
            所有工作流、自定义布局、多维标签、工程备忘与素材库均遵循统一 Repository 契约持久化，支持随时导出全量 JSON 或跨引擎迁移恢复。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onExportBackup}
            className="h-8 px-3.5 rounded-md bg-primary-base hover:bg-primary-hover text-text-on-primary text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>导出全量 JSON 备份</span>
          </button>

          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="h-8 px-3.5 rounded-md bg-surface-card hover:bg-state-hover border border-border-base hover:border-border-strong text-xs font-medium text-text-strong inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>从备份文件恢复</span>
          </button>

          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            onChange={onImportBackup}
            className="hidden"
          />
        </div>
      </section>

      <div className="border-t border-border-subtle" />

      <section className="space-y-3">
        <div>
          <h3 className="text-xs font-semibold text-text-strong">重置界面偏好</h3>
          <p className="text-[11px] text-text-muted mt-0.5">
            将视觉主题、卡片默认显示模式、画布连线参数及助手默认选项恢复为初始状态；不会删除任何工作流或素材。
          </p>
        </div>

        <button
          type="button"
          onClick={onResetAllPreferences}
          className="h-8 px-3.5 rounded-md bg-surface-card hover:bg-state-hover border border-border-base hover:border-border-strong text-xs font-medium text-text-base inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>恢复默认偏好设置</span>
        </button>
      </section>

      {backupStatus && (
        <div
          className={`p-3 rounded-lg border text-xs ${
            backupStatus.kind === 'success'
              ? 'bg-status-success-soft border-status-success-border text-status-success-text'
              : 'bg-status-danger-soft border-status-danger-border text-status-danger-text'
          }`}
        >
          {backupStatus.text}
        </div>
      )}
    </div>
  );
};
