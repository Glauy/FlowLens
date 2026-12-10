/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { ZoomIn, ZoomOut, RotateCcw, ImageOff } from 'lucide-react';

interface ImageViewerViewProps {
  src: string;
  alt?: string;
}

export const ImageViewerView: React.FC<ImageViewerViewProps> = ({
  src,
  alt
}) => {
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [naturalDim, setNaturalDim] = useState<{ width: number; height: number } | null>(null);
  const [hasError, setHasError] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    setScale(1);
    setPosition({ x: 0, y: 0 });
    setIsDragging(false);
    setNaturalDim(null);
    setHasError(false);
  }, [src]);

  const applyScale = useCallback((computeNext: (prev: number) => number) => {
    setScale(prev => {
      const next = Math.min(Math.max(computeNext(prev), 0.4), 5.0);
      if (next <= 1) {
        setPosition({ x: 0, y: 0 });
      }
      return next;
    });
  }, []);

  const handleZoomIn = () => applyScale(s => s * 1.25);
  const handleZoomOut = () => applyScale(s => s / 1.25);
  const handleReset = () => {
    setScale(1);
    setPosition({ x: 0, y: 0 });
  };

  const handleDoubleClick = () => {
    if (hasError) return;
    if (scale > 1.05) {
      handleReset();
    } else {
      setScale(2);
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (scale <= 1 || e.button !== 0) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX - position.x, y: e.clientY - position.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    setPosition({
      x: e.clientX - dragStartRef.current.x,
      y: e.clientY - dragStartRef.current.y
    });
  };

  const handleMouseUp = () => setIsDragging(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const clampedDelta = Math.max(-120, Math.min(120, e.deltaY));
      const factor = Math.exp(-clampedDelta * 0.0024);
      applyScale(s => s * factor);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [applyScale]);

  return (
    <div
      ref={containerRef}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onDoubleClick={handleDoubleClick}
      className={`relative w-full max-w-4xl max-h-[75vh] min-h-[380px] bg-surface-media rounded-lg overflow-hidden flex items-center justify-center select-none shadow-dialog ${
        scale > 1 ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
      }`}
    >
      {hasError ? (
        <div className="flex flex-col items-center justify-center gap-2 text-text-on-media-muted p-8">
          <ImageOff className="w-10 h-10 text-text-on-media-muted" />
          <p className="text-xs text-text-on-media-muted">无法加载此图像文件，可能数据已损坏或格式不受支持</p>
        </div>
      ) : (
        <img
          src={src}
          alt={alt || 'Image Preview'}
          onLoad={e => {
            const img = e.currentTarget;
            setNaturalDim({ width: img.naturalWidth, height: img.naturalHeight });
          }}
          onError={() => setHasError(true)}
          style={{
            transform: `translate(${position.x}px, ${position.y}px) scale(${scale})`,
            transition: isDragging ? 'none' : 'transform 0.14s ease-out'
          }}
          className="max-h-[72vh] max-w-full object-contain pointer-events-none rounded-sm will-change-transform"
          draggable={false}
        />
      )}

      {!hasError && (
        <div
          className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-1.5 rounded-md bg-surface-popover border border-border-base text-xs text-text-base shadow-popover font-mono tabular-nums"
          onDoubleClick={e => e.stopPropagation()}
          onMouseDown={e => e.stopPropagation()}
        >
          {naturalDim && (
            <>
              <span className="text-[11px] text-text-muted">
                {naturalDim.width} × {naturalDim.height}
              </span>
              <div className="w-px h-3 bg-border-base mx-0.5" />
            </>
          )}

          <button
            onClick={handleZoomOut}
            className="p-1 hover:text-text-strong rounded-sm hover:bg-state-hover cursor-pointer"
            title="缩小"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>

          <span className="font-bold text-text-strong px-1 min-w-[44px] text-center">
            {Math.round(scale * 100)}%
          </span>

          <button
            onClick={handleZoomIn}
            className="p-1 hover:text-text-strong rounded-sm hover:bg-state-hover cursor-pointer"
            title="放大"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-3 bg-border-base mx-0.5" />

          <button
            onClick={handleReset}
            className="p-1 hover:text-text-strong rounded-sm hover:bg-state-hover cursor-pointer text-text-muted"
            title="重置缩放与位置 (或双击图像)"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
