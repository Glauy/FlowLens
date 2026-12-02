/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { X, Keyboard, Command, Play, MousePointer, Search, Sliders } from 'lucide-react';

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ShortcutItem {
  keys: string[];
  desc: string;
}

interface ShortcutGroup {
  category: string;
  icon: React.ReactNode;
  items: ShortcutItem[];
}

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  isOpen,
  onClose
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isMac = typeof window !== 'undefined' && navigator.platform.toUpperCase().indexOf('MAC') >= 0;
  const modKey = isMac ? '⌘' : 'Ctrl';

  const groups: ShortcutGroup[] = [
    {
      category: '画布浏览与导览',
      icon: <MousePointer className="w-4 h-4 text-primary-text" />,
      items: [
        { keys: ['F'], desc: '适应画布（最佳缩放全景居中）' },
        { keys: [modKey, 'F'], desc: '在画布中秒级搜索并聚焦定位节点' },
        { keys: ['滚轮'], desc: '缩放画布视口' },
        { keys: ['空白处拖拽'], desc: '平移平滑移动画布' },
        { keys: ['Shift', '框选 / 点击'], desc: '批量多选节点，唤起智能对齐工具栏' },
        { keys: [modKey, 'Z'], desc: '撤销上一步节点布局调整' },
        { keys: [modKey, 'Y'], desc: '重做下一步节点布局调整' }
      ]
    },
    {
      category: '模拟运行与执行调试',
      icon: <Play className="w-4 h-4 text-primary-text" />,
      items: [
        { keys: ['Space'], desc: '播放 / 暂停模拟工作流执行' },
        { keys: ['→'], desc: '单步前进（执行下一阶段节点）' },
        { keys: ['←'], desc: '单步回退（返回上一阶段节点）' },
        { keys: ['Esc'], desc: '退出模拟运行调试模式' }
      ]
    },
    {
      category: '节点详情与连线交互',
      icon: <Sliders className="w-4 h-4 text-primary-text" />,
      items: [
        { keys: ['双击节点'], desc: '滑出右侧参数详情、端口与素材绑定' },
        { keys: ['双击标题'], desc: '在顶部 Header 直接就地行内重命名工作流' },
        { keys: ['I'], desc: '展开 / 折叠“资料与备忘”抽屉' },
        { keys: ['悬停连线'], desc: '探针实时监视数据类型与流向' },
        { keys: ['点击连线/端口'], desc: '选中并平滑居中聚焦源节点 / 目标节点' }
      ]
    },
    {
      category: '全局导航与搜索',
      icon: <Command className="w-4 h-4 text-primary-text" />,
      items: [
        { keys: [modKey, 'K'], desc: '唤起全局 Omni-Search 全知搜索面板' },
        { keys: [modKey, 'B'], desc: '展开 / 收起左侧全局导航侧边栏' },
        { keys: ['?'], desc: '打开本快捷键速查手册' }
      ]
    }
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-scrim backdrop-blur-sm flex items-center justify-center p-4 select-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-surface-dialog border border-border-strong rounded-lg shadow-dialog overflow-hidden flex flex-col text-text-base"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-14 px-5 border-b border-border-base flex items-center justify-between bg-surface-sidebar">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-primary-soft border border-primary-border flex items-center justify-center text-primary-text">
              <Keyboard className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-text-strong">FlowLens 键盘快捷键速查指南</h3>
              <p className="text-[11px] text-text-muted">支持全键盘极速导览、单步调试与高阶拓扑探查</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-text-muted hover:text-text-strong hover:bg-state-hover rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 max-h-[75vh] overflow-y-auto space-y-5">
          {groups.map(group => (
            <div key={group.category} className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-text-strong">
                {group.icon}
                <span>{group.category}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {group.items.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between p-2.5 bg-surface-card border border-border-base rounded-md text-xs"
                  >
                    <span className="text-text-base text-[11px] font-medium pr-2 truncate" title={item.desc}>
                      {item.desc}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.keys.map((k, kIdx) => (
                        <kbd
                          key={kIdx}
                          className="px-2 py-0.5 rounded-sm bg-surface-sunken border border-border-base text-[10px] font-mono font-semibold text-text-strong"
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-border-base bg-surface-sidebar flex items-center justify-between text-[11px] text-text-subtle font-mono">
          <span>提示: 随时按下键盘字母「?」可快速唤出此面板</span>
          <button
            onClick={onClose}
            className="px-3 py-1 bg-surface-card hover:bg-surface-popover border border-border-base text-text-base rounded-md font-sans text-xs transition-colors cursor-pointer"
          >
            知道了 (Esc)
          </button>
        </div>
      </div>
    </div>
  );
};
