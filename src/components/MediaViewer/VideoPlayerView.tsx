/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  RotateCcw,
  AlertTriangle
} from 'lucide-react';

interface VideoPlayerViewProps {
  src: string;
  title?: string;
  autoPlay?: boolean;
}

export const VideoPlayerView: React.FC<VideoPlayerViewProps> = ({
  src,
  autoPlay = true
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [isLoop, setIsLoop] = useState(true);
  const [hasError, setHasError] = useState(false);

  const controlsTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    setHasError(false);
    setShowControls(true);
  }, [src]);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const handleMouseMove = () => {
    setShowControls(true);
    if (controlsTimeoutRef.current) window.clearTimeout(controlsTimeoutRef.current);
    controlsTimeoutRef.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) {
        setShowControls(false);
      }
    }, 2600);
  };

  useEffect(() => {
    return () => {
      if (controlsTimeoutRef.current) window.clearTimeout(controlsTimeoutRef.current);
    };
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || hasError) return;
    if (!video.paused) {
      video.pause();
    } else {
      video.play().catch(() => setIsPlaying(false));
    }
  }, [hasError]);

  const handleTimeUpdate = () => {
    if (videoRef.current) {
      setCurrentTime(videoRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video) return;
    setDuration(video.duration || 0);
    video.volume = volume;
    video.loop = isLoop;
    video.playbackRate = playbackRate;
    if (autoPlay) {
      video.play().catch(() => setIsPlaying(false));
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = parseFloat(e.target.value);
    setCurrentTime(time);
    if (videoRef.current) {
      videoRef.current.currentTime = time;
    }
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setVolume(val);
    if (videoRef.current) {
      videoRef.current.volume = val;
      videoRef.current.muted = val === 0;
      setIsMuted(val === 0);
    }
  };

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.muted || video.volume === 0) {
      const nextVol = volume > 0 ? volume : 0.6;
      video.muted = false;
      video.volume = nextVol;
      setVolume(nextVol);
      setIsMuted(false);
    } else {
      video.muted = true;
      setIsMuted(true);
    }
  }, [volume]);

  const cycleSpeed = () => {
    const speeds = [0.5, 1, 1.5, 2];
    const nextIdx = (speeds.indexOf(playbackRate) + 1) % speeds.length;
    const nextSpeed = speeds[nextIdx];
    setPlaybackRate(nextSpeed);
    if (videoRef.current) {
      videoRef.current.playbackRate = nextSpeed;
    }
  };

  const toggleFullscreen = useCallback(() => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }, []);

  const formatTime = (seconds: number) => {
    if (!isFinite(seconds) || isNaN(seconds)) return '00:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        e.stopPropagation();
        togglePlay();
      } else if (e.code === 'ArrowRight' && videoRef.current) {
        e.preventDefault();
        e.stopPropagation();
        videoRef.current.currentTime = Math.min(videoRef.current.currentTime + 2, duration || 0);
      } else if (e.code === 'ArrowLeft' && videoRef.current) {
        e.preventDefault();
        e.stopPropagation();
        videoRef.current.currentTime = Math.max(videoRef.current.currentTime - 2, 0);
      } else if (e.key.toLowerCase() === 'm' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        toggleMute();
      } else if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        toggleFullscreen();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [duration, togglePlay, toggleMute, toggleFullscreen]);

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      className="relative w-full max-w-4xl max-h-[75vh] aspect-video bg-surface-media rounded-lg overflow-hidden flex items-center justify-center select-none shadow-dialog group"
    >
      {hasError ? (
        <div className="flex flex-col items-center justify-center gap-2 text-text-on-media-muted p-8 text-center">
          <AlertTriangle className="w-9 h-9 text-status-warning-text" />
          <p className="text-xs font-medium text-text-on-media">视频解码失败或源文件不可用</p>
          <p className="text-[11px] text-text-on-media-muted">请尝试点击右上角下载原文件并在本地播放器中打开</p>
        </div>
      ) : (
        <>
          <video
            ref={videoRef}
            src={src}
            className="w-full h-full object-contain cursor-pointer"
            onClick={togglePlay}
            onTimeUpdate={handleTimeUpdate}
            onLoadedMetadata={handleLoadedMetadata}
            onPlay={() => setIsPlaying(true)}
            onPause={() => {
              setIsPlaying(false);
              setShowControls(true);
            }}
            onEnded={() => {
              if (!isLoop) setIsPlaying(false);
            }}
            onError={() => {
              setIsPlaying(false);
              setHasError(true);
            }}
            playsInline
          />

          {!isPlaying && (
            <button
              onClick={togglePlay}
              className="absolute inset-0 m-auto w-14 h-14 rounded-full bg-primary-base hover:bg-primary-hover text-text-on-primary flex items-center justify-center shadow-dialog transition-colors cursor-pointer z-10"
              title="播放 (Space)"
            >
              <Play className="w-6 h-6 fill-current ml-0.5" />
            </button>
          )}

          <div
            className={`absolute bottom-0 left-0 right-0 p-3 bg-media-scrim backdrop-blur-sm border-t border-border-on-media transition-opacity duration-200 flex flex-col gap-2 z-20 ${
              showControls || !isPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            <div className="relative w-full flex items-center">
              <input
                type="range"
                min={0}
                max={duration || 100}
                step={0.05}
                value={currentTime}
                onChange={handleSeek}
                className="w-full h-1.5 bg-surface-media rounded-full appearance-none cursor-pointer accent-[var(--color-primary-text)] border border-border-on-media"
              />
            </div>

            <div className="flex items-center justify-between text-xs text-text-on-media">
              <div className="flex items-center gap-3">
                <button
                  onClick={togglePlay}
                  className="p-1.5 hover:text-text-on-media text-text-on-media-muted transition-colors cursor-pointer"
                  title={isPlaying ? '暂停 (Space)' : '播放 (Space)'}
                >
                  {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
                </button>

                <div className="font-mono tabular-nums text-[11px] text-text-on-media-muted">
                  <span className="text-text-on-media font-semibold">{formatTime(currentTime)}</span>
                  <span className="mx-1">/</span>
                  <span>{formatTime(duration)}</span>
                </div>

                <div className="flex items-center gap-1.5 ml-1">
                  <button
                    onClick={toggleMute}
                    className="p-1 hover:text-text-on-media text-text-on-media-muted transition-colors cursor-pointer"
                    title={isMuted ? '取消静音 (M)' : '静音 (M)'}
                  >
                    {isMuted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={isMuted ? 0 : volume}
                    onChange={handleVolumeChange}
                    className="w-16 h-1 bg-surface-media rounded-full appearance-none cursor-pointer accent-[var(--color-primary-text)] border border-border-on-media"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    const next = !isLoop;
                    setIsLoop(next);
                    if (videoRef.current) videoRef.current.loop = next;
                  }}
                  className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                    isLoop ? 'text-text-on-primary bg-primary-base' : 'text-text-on-media-muted hover:text-text-on-media'
                  }`}
                  title={isLoop ? '循环播放: 开启' : '循环播放: 关闭'}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>

                <button
                  onClick={cycleSpeed}
                  className="px-2 py-0.5 rounded-sm text-[11px] font-mono tabular-nums font-bold bg-surface-media/90 hover:bg-surface-media text-text-on-media border border-border-on-media transition-colors cursor-pointer"
                  title="切换播放倍速"
                >
                  {playbackRate}x
                </button>

                <button
                  onClick={toggleFullscreen}
                  className="p-1.5 hover:text-text-on-media text-text-on-media-muted transition-colors cursor-pointer"
                  title="全屏切换 (F)"
                >
                  {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
