/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';

export function useFloatingDragPanel(options: {
  enabled: boolean;
  isOpen: boolean;
  presentation: 'docked' | 'floating';
  defaultCorner: 'top-right' | 'bottom-right';
}) {
  const { enabled, isOpen, presentation, defaultCorner } = options;
  const panelRef = useRef<HTMLElement>(null);
  const [floatingPos, setFloatingPos] = useState<{ x: number; y: number } | null>(null);
  const [hasCustomPos, setHasCustomPos] = useState(false);
  const [isDraggingPanel, setIsDraggingPanel] = useState(false);

  useEffect(() => {
    if (presentation !== 'floating') return;
    const panelEl = panelRef.current;
    const parentEl = panelEl?.parentElement;
    if (!panelEl || !parentEl) return;

    const clampOrAlignPosition = () => {
      const parentRect = parentEl.getBoundingClientRect();
      const panelWidth = panelEl.offsetWidth || (isOpen ? 400 : 144);
      const panelHeight = panelEl.offsetHeight || (isOpen ? 620 : 38);
      const margin = 12;
      const edgeOffset = defaultCorner === 'bottom-right' ? 20 : 16;
      const maxX = Math.max(margin, parentRect.width - panelWidth - margin);
      const maxY = Math.max(margin, parentRect.height - panelHeight - margin);
      const defaultX = Math.max(margin, parentRect.width - panelWidth - edgeOffset);
      const defaultY =
        defaultCorner === 'bottom-right'
          ? Math.max(margin, parentRect.height - panelHeight - edgeOffset)
          : Math.min(maxY, edgeOffset);

      if (!hasCustomPos) {
        setFloatingPos(prev =>
          prev && prev.x === defaultX && prev.y === defaultY ? prev : { x: defaultX, y: defaultY }
        );
        return;
      }

      setFloatingPos(prev => {
        if (!prev) return { x: defaultX, y: defaultY };
        const clampedX = Math.min(Math.max(margin, prev.x), maxX);
        const clampedY = Math.min(Math.max(margin, prev.y), maxY);
        if (prev.x === clampedX && prev.y === clampedY) return prev;
        return { x: clampedX, y: clampedY };
      });
    };

    clampOrAlignPosition();
    const ro = new ResizeObserver(() => clampOrAlignPosition());
    ro.observe(parentEl);
    ro.observe(panelEl);
    return () => ro.disconnect();
  }, [enabled, isOpen, presentation, defaultCorner, hasCustomPos]);

  const handleResetFloatingPos = () => {
    const panelEl = panelRef.current;
    const parentEl = panelEl?.parentElement;
    if (!panelEl || !parentEl) return;
    const parentRect = parentEl.getBoundingClientRect();
    const panelWidth = panelEl.offsetWidth || (isOpen ? 400 : 144);
    const panelHeight = panelEl.offsetHeight || (isOpen ? 620 : 38);
    const margin = 12;
    const edgeOffset = defaultCorner === 'bottom-right' ? 20 : 16;
    const maxY = Math.max(margin, parentRect.height - panelHeight - margin);
    setFloatingPos({
      x: Math.max(margin, parentRect.width - panelWidth - edgeOffset),
      y:
        defaultCorner === 'bottom-right'
          ? Math.max(margin, parentRect.height - panelHeight - edgeOffset)
          : Math.min(maxY, edgeOffset)
    });
    setHasCustomPos(false);
  };

  const startFloatingDrag = (
    e: React.PointerEvent<HTMLElement>,
    onClickWithoutDrag?: () => void
  ) => {
    if (presentation !== 'floating' || e.button !== 0) return;
    const panelEl = panelRef.current;
    const parentEl = panelEl?.parentElement;
    if (!panelEl || !parentEl) return;

    e.preventDefault();
    e.stopPropagation();

    const parentRect = parentEl.getBoundingClientRect();
    const panelRect = panelEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const originX = floatingPos ? floatingPos.x : panelRect.left - parentRect.left;
    const originY = floatingPos ? floatingPos.y : panelRect.top - parentRect.top;
    let didDrag = false;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (!didDrag && Math.hypot(dx, dy) <= 4) return;
      if (!didDrag) {
        didDrag = true;
        setIsDraggingPanel(true);
      }
      const margin = 12;
      const maxX = Math.max(margin, parentRect.width - panelRect.width - margin);
      const maxY = Math.max(margin, parentRect.height - panelRect.height - margin);
      setFloatingPos({
        x: Math.min(Math.max(margin, originX + dx), maxX),
        y: Math.min(Math.max(margin, originY + dy), maxY)
      });
      setHasCustomPos(true);
    };

    const handlePointerUp = () => {
      setIsDraggingPanel(false);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      if (!didDrag && onClickWithoutDrag) {
        onClickWithoutDrag();
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
  };

  return {
    panelRef,
    floatingPos,
    hasCustomPos,
    isDraggingPanel,
    handleResetFloatingPos,
    startFloatingDrag
  };
}
