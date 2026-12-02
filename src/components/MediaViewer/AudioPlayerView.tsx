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
  RotateCcw,
  AlertTriangle
} from 'lucide-react';

interface AudioPlayerViewProps {
  src: string;
  title?: string;
  autoPlay?: boolean;
}

const WAVEFORM_BARS = [
  40, 65, 80, 50, 95, 70, 85, 60, 45, 90, 100, 75,
  55, 85, 65, 40, 90, 80, 60, 70, 95, 50, 40, 85,
  72, 58, 88, 62
];

const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 2];

export const AudioPlayerView: React.FC<AudioPlayerViewProps> = ({
  src,
  title,
  autoPlay = true
}) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [isLoop, setIsLoop] = useState(true);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    setHasError(false);
  }, [src]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || hasError) return;
    if (!audio.paused) {
      audio.pause();
    } else {
      audio.play().catch(() => setIsPlaying(false));
    }
  }, [hasError]);

  const handleTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    const audio = audioRef.current;
    if (!audio) return;
    setDuration(audio.duration || 0);
    audio.volume = volume;
    audio.loop = isLoop;
    audio.playbackRate = playbackRate;
    if (autoPlay) {
      audio.play().catch(() => setIsPlaying(false));
    }
  };

  const seekToTime = useCallback(
    (time: number) => {
      const clamped = Math.max(0, Math.min(time, duration || 0));
      setCurrentTime(clamped);
      if (audioRef.current) {
        audioRef.current.currentTime = clamped;
      }
    },
    [duration]
  );

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    seekToTime(parseFloat(e.target.value));
  };

  const handleWaveformClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!duration || hasError) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seekToTime(ratio * duration);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setVolume(val);
    if (audioRef.current) {
      audioRef.current.volume = val;
      audioRef.current.muted = val === 0;
      setIsMuted(val === 0);
    }
  };

  const toggleMute = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.muted || audio.volume === 0) {
      const nextVol = volume > 0 ? volume : 0.6;
      audio.muted = false;
      audio.volume = nextVol;
      setVolume(nextVol);
      setIsMuted(false);
    } else {
      audio.muted = true;
      setIsMuted(true);
    }
  }, [volume]);

  const cycleSpeed = () => {
    const nextIdx = (PLAYBACK_SPEEDS.indexOf(playbackRate) + 1) % PLAYBACK_SPEEDS.length;
    const nextSpeed = PLAYBACK_SPEEDS[nextIdx];
    setPlaybackRate(nextSpeed);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextSpeed;
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        e.stopPropagation();
        togglePlay();
      } else if (e.code === 'ArrowRight' && audioRef.current) {
        e.preventDefault();
        e.stopPropagation();
        seekToTime(audioRef.current.currentTime + 5);
      } else if (e.code === 'ArrowLeft' && audioRef.current) {
        e.preventDefault();
        e.stopPropagation();
        seekToTime(audioRef.current.currentTime - 5);
      } else if (e.key.toLowerCase() === 'm' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        toggleMute();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [togglePlay, seekToTime, toggleMute]);

  const formatTime = (seconds: number) => {
    if (!isFinite(seconds) || isNaN(seconds)) return '00:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="w-full max-w-xl bg-surface-card border border-border-base rounded-lg p-6 shadow-dialog flex flex-col items-center select-none text-text-base">
      <audio
        ref={audioRef}
        src={src}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          if (!isLoop) setIsPlaying(false);
        }}
        onError={() => {
          setIsPlaying(false);
          setHasError(true);
        }}
      />

      {hasError ? (
        <div className="w-full py-10 flex flex-col items-center justify-center gap-2 text-text-muted">
          <AlertTriangle className="w-8 h-8 text-status-warning-text" />
          <p className="text-xs font-medium text-text-strong">音频加载或解码失败</p>
          <p className="text-[11px] text-text-muted">请尝试下载源文件并在本地播放器中检查</p>
        </div>
      ) : (
        <>
          <div
            onClick={handleWaveformClick}
            className="w-full h-24 bg-surface-sunken border border-border-base hover:border-border-strong rounded-md px-4 flex items-center justify-between gap-1 overflow-hidden relative mb-5 cursor-pointer transition-colors"
            title="点击波形任意位置跳转播放进度"
          >
            {WAVEFORM_BARS.map((h, idx) => {
              const progressPct = duration > 0 ? (currentTime / duration) * 100 : 0;
              const barPct = ((idx + 0.5) / WAVEFORM_BARS.length) * 100;
              const isPassed = barPct <= progressPct;

              return (
                <div
                  key={idx}
                  className={`flex-1 rounded-full transition-[height,background-color] duration-150 ${
                    isPassed ? 'bg-primary-text' : 'bg-border-strong'
                  }`}
                  style={{
                    height: isPlaying
                      ? `${Math.max(18, h * (0.62 + Math.sin(idx + currentTime * 4.5) * 0.35))}%`
                      : `${h * 0.52}%`
                  }}
                />
              );
            })}
          </div>

          <div className="text-center mb-4">
            <h4 className="text-sm font-bold text-text-strong truncate max-w-md">
              {title || '音频素材试听'}
            </h4>
            <span className="text-[11px] text-text-muted mt-0.5 block">
              空格 播放/暂停 · ←/→ 快进 5s · M 静音
            </span>
          </div>

          <div className="w-full mb-3 space-y-1">
            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.05}
              value={currentTime}
              onChange={handleSeek}
              className="w-full h-1.5 bg-surface-sunken rounded-full appearance-none cursor-pointer accent-[var(--color-primary-text)]"
            />
            <div className="flex justify-between text-[11px] font-mono tabular-nums text-text-muted">
              <span>{formatTime(currentTime)}</span>
              <span>{formatTime(duration)}</span>
            </div>
          </div>

          <div className="flex items-center justify-between w-full px-2 pt-2.5 border-t border-border-subtle">
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => {
                  const next = !isLoop;
                  setIsLoop(next);
                  if (audioRef.current) audioRef.current.loop = next;
                }}
                className={`p-2 rounded-md transition-colors cursor-pointer border ${
                  isLoop
                    ? 'text-primary-text bg-primary-soft border-primary-border'
                    : 'text-text-muted hover:text-text-strong border-transparent'
                }`}
                title={isLoop ? '循环播放: 开启' : '循环播放: 关闭'}
              >
                <RotateCcw className="w-4 h-4" />
              </button>

              <button
                onClick={cycleSpeed}
                className="px-2 py-1 rounded-sm text-[11px] font-mono tabular-nums font-semibold bg-surface-sunken hover:bg-state-hover text-text-base border border-border-base transition-colors cursor-pointer"
                title="切换播放倍速"
              >
                {playbackRate}x
              </button>
            </div>

            <button
              onClick={togglePlay}
              className="w-12 h-12 rounded-full bg-primary-base hover:bg-primary-hover text-text-on-primary flex items-center justify-center transition-colors cursor-pointer"
              title={isPlaying ? '暂停 (Space)' : '播放 (Space)'}
            >
              {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
            </button>

            <div className="flex items-center gap-2">
              <button
                onClick={toggleMute}
                className="p-1 text-text-muted hover:text-text-strong transition-colors cursor-pointer"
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
                className="w-16 h-1 bg-surface-sunken rounded-full appearance-none cursor-pointer accent-[var(--color-primary-text)]"
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
};
