/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Palette,
  Paintbrush,
  LayoutGrid,
  Sliders,
  Bot,
  Database
} from 'lucide-react';
import {
  useAppearance,
  setStoredAppearance
} from '../../lib/appearance';
import {
  usePreferences,
  SettingsTabId
} from '../../lib/preferences';
import {
  CanvasSettings,
  DEFAULT_CANVAS_SETTINGS,
  loadCanvasSettings,
  saveCanvasSettings,
  CANVAS_SETTINGS_EVENT
} from '../../types/canvasSettings';
import {
  fetchLlmProviders,
  LlmProviderId,
  LlmProviderPublicInfo,
  loadLlmProviderPreference,
  saveLlmProviderPreference,
  LLM_PREF_EVENT
} from '../../lib/llm/workflowLlmClient';
import {
  BackendAgentProfile,
  pythonBackendClient
} from '../../lib/backend';
import {
  getActiveStorageModeInfo,
  refreshSystemCapabilities,
  StorageService,
  type ActiveStorageModeInfo,
  type SystemCapabilitiesResponse
} from '../../lib/storage';
import {
  probeLocalComfyUiStatus,
  type ComfyUiStatusPayload
} from '../../lib/backend/comfyUiClient';
import { AppearanceSettingsTab } from './tabs/AppearanceSettingsTab';
import { NodeColorSettingsTab } from './tabs/NodeColorSettingsTab';
import {
  CanvasSettingsTab,
  LibrarySettingsTab
} from './tabs/LibraryAndCanvasSettingsTabs';
import {
  AssistantSettingsTab,
  DataBackupSettingsTab
} from './tabs/AssistantAndDataSettingsTabs';

const LazyAgentRegistryModal = React.lazy(() =>
  import('../AgentCopilot/AgentRegistryModal').then(m => ({ default: m.AgentRegistryModal }))
);

const LazyComfyKnowledgeModal = React.lazy(() =>
  import('../AgentCopilot/ComfyKnowledgeModal').then(m => ({ default: m.ComfyKnowledgeModal }))
);

interface SettingsModalProps {
  isOpen: boolean;
  initialTab?: SettingsTabId;
  onClose: () => void;
  onDataImported?: () => void;
}

const TABS: { id: SettingsTabId; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'appearance', label: '外观与主题', icon: Palette },
  { id: 'node_colors', label: '节点配色', icon: Paintbrush },
  { id: 'library', label: '卡片与知识库', icon: LayoutGrid },
  { id: 'canvas', label: '画布与导览', icon: Sliders },
  { id: 'assistant', label: '助手与大模型', icon: Bot },
  { id: 'data', label: '数据与备份', icon: Database }
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  initialTab = 'appearance',
  onClose,
  onDataImported
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);
  const { theme, mode, setTheme, setMode } = useAppearance();
  const { preferences, updatePreferences, resetPreferences } = usePreferences();

  const [canvasSettings, setCanvasSettings] = useState<CanvasSettings>(loadCanvasSettings);
  const [llmProviders, setLlmProviders] = useState<LlmProviderPublicInfo[]>([]);
  const [llmLoading, setLlmLoading] = useState(false);
  const [llmError, setLlmError] = useState<string | null>(null);
  const [selectedProviderId, setSelectedProviderId] = useState<LlmProviderId | ''>(
    () => loadLlmProviderPreference().providerId || ''
  );
  const [selectedModel, setSelectedModel] = useState<string>(
    () => loadLlmProviderPreference().model || ''
  );

  const [profiles, setProfiles] = useState<BackendAgentProfile[]>([]);
  const [systemCaps, setSystemCaps] = useState<SystemCapabilitiesResponse | null>(null);
  const [storageModeInfo, setStorageModeInfo] = useState<ActiveStorageModeInfo | null>(null);
  const [backupStatus, setBackupStatus] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [isRegistryOpen, setIsRegistryOpen] = useState(false);
  const [isKnowledgeOpen, setIsKnowledgeOpen] = useState(false);
  const [comfyUrlDraft, setComfyUrlDraft] = useState<string>(() => preferences.comfyUiUrl || '');
  const [comfyProbeLoading, setComfyProbeLoading] = useState(false);
  const [comfyProbeResult, setComfyProbeResult] = useState<ComfyUiStatusPayload | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const knowledgeTriggerRef = useRef<HTMLButtonElement>(null);

  const handleTestComfyUi = async () => {
    const trimmed = comfyUrlDraft.trim();
    updatePreferences({ comfyUiUrl: trimmed });
    setComfyProbeLoading(true);
    try {
      const status = await probeLocalComfyUiStatus(trimmed, true);
      setComfyProbeResult(status);
    } finally {
      setComfyProbeLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setBackupStatus(null);
      setCanvasSettings(loadCanvasSettings());
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen || isRegistryOpen || isKnowledgeOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, isRegistryOpen, isKnowledgeOpen, onClose]);

  useEffect(() => {
    const handleCanvasSync = (e: Event) => {
      const detail = (e as CustomEvent<CanvasSettings>).detail;
      if (detail) setCanvasSettings(detail);
    };
    const handleLlmSync = () => {
      const pref = loadLlmProviderPreference();
      if (pref.providerId) setSelectedProviderId(pref.providerId);
      if (pref.model !== undefined) setSelectedModel(pref.model);
    };
    window.addEventListener(CANVAS_SETTINGS_EVENT, handleCanvasSync);
    window.addEventListener(LLM_PREF_EVENT, handleLlmSync);
    return () => {
      window.removeEventListener(CANVAS_SETTINGS_EVENT, handleCanvasSync);
      window.removeEventListener(LLM_PREF_EVENT, handleLlmSync);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    setLlmLoading(true);
    setLlmError(null);
    fetchLlmProviders()
      .then(data => {
        if (cancelled) return;
        setLlmProviders(data.providers || []);
        const pref = loadLlmProviderPreference();
        const activeProv =
          data.providers.find(p => p.id === pref.providerId) ||
          data.providers.find(p => p.id === data.defaultProviderId) ||
          data.providers[0];
        if (activeProv) {
          setSelectedProviderId(activeProv.id);
          const validModel = activeProv.models.some(m => m.id === pref.model)
            ? pref.model!
            : activeProv.defaultModel;
          setSelectedModel(validModel);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLlmError('暂无法读取服务端模型注册列表');
        }
      })
      .finally(() => {
        if (!cancelled) setLlmLoading(false);
      });

    pythonBackendClient
      .listAssistantProfiles()
      .then(list => {
        if (!cancelled) setProfiles(list);
      })
      .catch(() => {});

    Promise.all([getActiveStorageModeInfo(), refreshSystemCapabilities()])
      .then(([modeInfo, caps]) => {
        if (cancelled) return;
        setStorageModeInfo(modeInfo);
        setSystemCaps(caps);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const updateCanvas = (patch: Partial<CanvasSettings>) => {
    setCanvasSettings(prev => {
      const next = { ...prev, ...patch };
      saveCanvasSettings(next);
      return next;
    });
  };

  const activeProviderMeta = llmProviders.find(p => p.id === selectedProviderId);

  const handleSelectProvider = (provider: LlmProviderPublicInfo) => {
    setSelectedProviderId(provider.id);
    setSelectedModel(provider.defaultModel);
    saveLlmProviderPreference({ providerId: provider.id, model: provider.defaultModel });
  };

  const handleSelectModel = (modelId: string) => {
    setSelectedModel(modelId);
    if (!selectedProviderId) return;
    saveLlmProviderPreference({ providerId: selectedProviderId, model: modelId });
  };

  const handleExportBackup = async () => {
    try {
      const json = await StorageService.exportFullBackup();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `FlowLens_Backup_${dateStr}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBackupStatus({ kind: 'success', text: '全量备份 JSON 已开始下载。' });
    } catch {
      setBackupStatus({ kind: 'error', text: '导出备份失败，请重试。' });
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const { importedCount } = await StorageService.importFullBackup(text);
      setBackupStatus({
        kind: 'success',
        text: `已恢复备份数据（包含 ${importedCount} 个工作流记录）。`
      });
      onDataImported?.();
    } catch {
      setBackupStatus({ kind: 'error', text: '备份文件格式无效，请确认来自 FlowLens 导出。' });
    } finally {
      if (importInputRef.current) importInputRef.current.value = '';
    }
  };

  const handleResetAllPreferences = () => {
    resetPreferences();
    saveCanvasSettings(DEFAULT_CANVAS_SETTINGS);
    setCanvasSettings(DEFAULT_CANVAS_SETTINGS);
    setStoredAppearance('studio', 'light');
    saveLlmProviderPreference({});
    setBackupStatus({
      kind: 'success',
      text: '已将视觉主题、卡片展示、画布及助手默认偏好恢复为出厂设置（工作流数据不受影响）。'
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm flex items-center justify-center p-4 select-none"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="系统设置与个人偏好"
        onClick={e => e.stopPropagation()}
        className="w-full max-w-3xl h-[min(640px,86vh)] bg-surface-dialog border border-border-base rounded-lg shadow-dialog overflow-hidden flex flex-col text-text-base"
      >
        <div className="h-13 px-5 border-b border-border-subtle bg-surface-sidebar flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-sm font-semibold text-text-strong">设置与个人偏好</h2>
            <p className="text-[11px] text-text-muted">
              统一管理界面视觉、工作流卡片展示策略、画布行为与模型引擎配置
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-md flex items-center justify-center text-text-muted hover:text-text-strong hover:bg-state-hover transition-colors cursor-pointer"
            aria-label="关闭设置"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 flex min-h-0 overflow-hidden">
          <nav
            className="w-44 shrink-0 border-r border-border-subtle bg-surface-sidebar/70 p-2.5 space-y-1 overflow-y-auto"
            aria-label="设置分类"
          >
            {TABS.map(tab => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`w-full h-8 px-2.5 rounded-md flex items-center gap-2 text-xs transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-primary-soft text-primary-text font-medium'
                      : 'text-text-muted hover:text-text-strong hover:bg-state-hover'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {activeTab === 'appearance' && (
              <AppearanceSettingsTab
                theme={theme}
                mode={mode}
                onSelectTheme={setTheme}
                onSelectMode={setMode}
              />
            )}

            {activeTab === 'node_colors' && (
              <NodeColorSettingsTab
                canvasSettings={canvasSettings}
                updateCanvas={updateCanvas}
              />
            )}

            {activeTab === 'library' && (
              <LibrarySettingsTab
                preferences={preferences}
                updatePreferences={updatePreferences}
              />
            )}

            {activeTab === 'canvas' && (
              <CanvasSettingsTab
                preferences={preferences}
                updatePreferences={updatePreferences}
                canvasSettings={canvasSettings}
                updateCanvas={updateCanvas}
              />
            )}

            {activeTab === 'assistant' && (
              <AssistantSettingsTab
                preferences={preferences}
                updatePreferences={updatePreferences}
                profiles={profiles}
                systemCaps={systemCaps}
                llmProviders={llmProviders}
                llmLoading={llmLoading}
                llmError={llmError}
                selectedProviderId={selectedProviderId}
                selectedModel={selectedModel}
                activeProviderMeta={activeProviderMeta}
                onSelectProvider={handleSelectProvider}
                onSelectModel={handleSelectModel}
                onOpenRegistry={() => setIsRegistryOpen(true)}
                onOpenKnowledge={() => setIsKnowledgeOpen(true)}
                knowledgeTriggerRef={knowledgeTriggerRef}
                comfyUrlDraft={comfyUrlDraft}
                onChangeComfyUrlDraft={setComfyUrlDraft}
                comfyProbeLoading={comfyProbeLoading}
                comfyProbeResult={comfyProbeResult}
                onTestComfyUi={() => void handleTestComfyUi()}
              />
            )}

            {activeTab === 'data' && (
              <DataBackupSettingsTab
                systemCaps={systemCaps}
                storageModeInfo={storageModeInfo}
                backupStatus={backupStatus}
                importInputRef={importInputRef}
                onExportBackup={() => void handleExportBackup()}
                onImportBackup={handleImportBackup}
                onResetAllPreferences={handleResetAllPreferences}
              />
            )}
          </div>
        </div>
      </div>

      {isRegistryOpen && (
        <React.Suspense fallback={null}>
          <LazyAgentRegistryModal
            isOpen={isRegistryOpen}
            onClose={() => setIsRegistryOpen(false)}
          />
        </React.Suspense>
      )}

      {isKnowledgeOpen && (
        <React.Suspense fallback={null}>
          <LazyComfyKnowledgeModal
            isOpen={isKnowledgeOpen}
            onClose={() => setIsKnowledgeOpen(false)}
            returnFocusRef={knowledgeTriggerRef}
          />
        </React.Suspense>
      )}
    </div>
  );
};
