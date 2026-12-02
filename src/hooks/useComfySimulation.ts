/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { ComfyWorkflowRaw } from '../types/workflow';
import {
  ComfySimulationPlan,
  SimulationPlaybackState,
  SimulationSpeed,
  ComfySimNodeStatus
} from '../lib/comfyEngine/comfyTypes';
import { buildComfySimulationPlan } from '../lib/comfyEngine/comfyGraphAnalyzer';

export interface UseComfySimulationOptions {
  defaultAutoPan?: boolean;
  defaultSpeed?: SimulationSpeed;
}

export interface ComfySimulationController {
  // Status Flags
  isSimulating: boolean;
  playbackState: SimulationPlaybackState;
  currentStageIndex: number;
  totalStages: number;
  samplerProgress: number;
  speed: SimulationSpeed;
  autoPan: boolean;
  autoPanTrigger: number;
  currentStageTitle: string;
  currentStageDescription: string;
  isSamplerStage: boolean;
  samplerSteps?: number;

  // Plan Meta
  plan: ComfySimulationPlan | null;
  totalActiveNodes: number;
  totalPrunedNodes: number;

  // Real-time Canvas Lookup Maps
  activeNodeIds: Set<string>;
  completedNodeIds: Set<string>;
  prunedNodeIds: Set<string>;
  activeLinkIds: Set<number>;
  nodeStatusMap: Map<string, ComfySimNodeStatus>;

  // Playback Control Actions
  start: () => void;
  pause: () => void;
  resume: () => void;
  togglePlayPause: () => void;
  stepForward: () => void;
  stepBackward: () => void;
  jumpToStage: (stageIndex: number) => void;
  setSpeed: (speed: SimulationSpeed) => void;
  cycleSpeed: () => void;
  toggleAutoPan: () => void;
  close: () => void;
}

export function useComfySimulation(
  raw: ComfyWorkflowRaw | null,
  options: UseComfySimulationOptions = {}
): ComfySimulationController {
  const { defaultAutoPan = true, defaultSpeed = 1 } = options;

  // Build simulation plan whenever raw workflow changes
  const plan = useMemo<ComfySimulationPlan | null>(() => {
    if (!raw || !raw.nodes || raw.nodes.length === 0) return null;
    return buildComfySimulationPlan(raw);
  }, [raw]);

  // Core Simulation States
  const [isSimulating, setIsSimulating] = useState(false);
  const [playbackState, setPlaybackState] = useState<SimulationPlaybackState>('idle');
  const [currentStageIndex, setCurrentStageIndex] = useState(0);
  const [samplerProgress, setSamplerProgress] = useState(0);
  const [speed, setSpeedState] = useState<SimulationSpeed>(defaultSpeed);
  const [autoPan, setAutoPan] = useState(defaultAutoPan);
  const [autoPanTrigger, setAutoPanTrigger] = useState(0);

  // Trigger auto-pan safely
  const triggerAutoPan = useCallback(() => {
    if (autoPan) {
      setAutoPanTrigger(Date.now());
    }
  }, [autoPan]);

  // Actions
  const start = useCallback(() => {
    if (!plan || plan.stages.length === 0) return;
    setIsSimulating(true);
    setCurrentStageIndex(0);
    setSamplerProgress(0);
    setPlaybackState('running');
    triggerAutoPan();
  }, [plan, triggerAutoPan]);

  const pause = useCallback(() => {
    setPlaybackState('paused');
  }, []);

  const resume = useCallback(() => {
    if (playbackState === 'completed') {
      setCurrentStageIndex(0);
      setSamplerProgress(0);
    }
    setPlaybackState('running');
    triggerAutoPan();
  }, [playbackState, triggerAutoPan]);

  const togglePlayPause = useCallback(() => {
    if (playbackState === 'running') {
      pause();
    } else {
      resume();
    }
  }, [playbackState, pause, resume]);

  const stepForward = useCallback(() => {
    if (!plan || plan.stages.length === 0) return;
    if (currentStageIndex < plan.stages.length - 1) {
      setPlaybackState('paused');
      setCurrentStageIndex(i => i + 1);
      setSamplerProgress(0);
      triggerAutoPan();
    } else if (currentStageIndex === plan.stages.length - 1) {
      setPlaybackState('completed');
    }
  }, [plan, currentStageIndex, triggerAutoPan]);

  const stepBackward = useCallback(() => {
    if (currentStageIndex > 0) {
      setPlaybackState('paused');
      setCurrentStageIndex(i => i - 1);
      setSamplerProgress(0);
      triggerAutoPan();
    }
  }, [currentStageIndex, triggerAutoPan]);

  const jumpToStage = useCallback(
    (index: number) => {
      if (!plan || plan.stages.length === 0) return;
      const clamped = Math.max(0, Math.min(index, plan.stages.length - 1));
      setPlaybackState('paused');
      setCurrentStageIndex(clamped);
      setSamplerProgress(0);
      triggerAutoPan();
    },
    [plan, triggerAutoPan]
  );

  const cycleSpeed = useCallback(() => {
    setSpeedState(prev => {
      if (prev === 0.5) return 1;
      if (prev === 1) return 1.5;
      if (prev === 1.5) return 2;
      return 0.5;
    });
  }, []);

  const toggleAutoPanAction = useCallback(() => {
    setAutoPan(prev => !prev);
  }, []);

  const close = useCallback(() => {
    setIsSimulating(false);
    setPlaybackState('idle');
    setCurrentStageIndex(0);
    setSamplerProgress(0);
  }, []);

  // Execution Timer Engine (Driven by stage durations and sampler interpolation)
  useEffect(() => {
    if (!isSimulating || playbackState !== 'running' || !plan || plan.stages.length === 0) {
      return;
    }

    const currentStage = plan.stages[currentStageIndex];
    if (!currentStage) return;

    triggerAutoPan();

    const speedMultiplier = speed;
    const effectiveDuration = Math.max(currentStage.durationMs / speedMultiplier, 350);

    let progressInterval: number | null = null;
    let stageTimeout: number | null = null;

    if (currentStage.isSampler) {
      const steps = currentStage.samplerSteps || 20;
      const stepInterval = effectiveDuration / steps;
      let currentStep = 0;

      progressInterval = window.setInterval(() => {
        currentStep++;
        const pct = Math.min(Math.round((currentStep / steps) * 100), 100);
        setSamplerProgress(pct);

        if (currentStep >= steps) {
          if (progressInterval) clearInterval(progressInterval);
          if (currentStageIndex < plan.stages.length - 1) {
            setCurrentStageIndex(i => i + 1);
            setSamplerProgress(0);
          } else {
            setPlaybackState('completed');
          }
        }
      }, stepInterval);
    } else {
      stageTimeout = window.setTimeout(() => {
        if (currentStageIndex < plan.stages.length - 1) {
          setCurrentStageIndex(i => i + 1);
          setSamplerProgress(0);
        } else {
          setPlaybackState('completed');
        }
      }, effectiveDuration);
    }

    return () => {
      if (progressInterval) clearInterval(progressInterval);
      if (stageTimeout) clearTimeout(stageTimeout);
    };
  }, [isSimulating, playbackState, currentStageIndex, plan, speed, triggerAutoPan]);

  // Global Keyboard Navigation (Space, ArrowLeft, ArrowRight, Escape)
  useEffect(() => {
    if (!isSimulating) return;

    const handleSimulationKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        stepForward();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        stepBackward();
      } else if (e.code === 'Escape') {
        e.preventDefault();
        close();
      }
    };

    window.addEventListener('keydown', handleSimulationKeyDown);
    return () => window.removeEventListener('keydown', handleSimulationKeyDown);
  }, [isSimulating, togglePlayPause, stepForward, stepBackward, close]);

  // Derived Real-time Sets & Maps for rendering
  const activeNodeIds = useMemo<Set<string>>(() => {
    if (!isSimulating || !plan || !plan.stages[currentStageIndex]) return new Set();
    return new Set(plan.stages[currentStageIndex].nodeIds);
  }, [isSimulating, plan, currentStageIndex]);

  const completedNodeIds = useMemo<Set<string>>(() => {
    if (!isSimulating || !plan) return new Set();
    if (playbackState === 'completed') {
      const allActive = new Set<string>();
      plan.stages.forEach(stg => stg.nodeIds.forEach(id => allActive.add(id)));
      return allActive;
    }
    const completed = new Set<string>();
    plan.stages.slice(0, currentStageIndex).forEach(stg => {
      stg.nodeIds.forEach(id => completed.add(id));
    });
    return completed;
  }, [isSimulating, plan, currentStageIndex, playbackState]);

  const prunedNodeIds = useMemo<Set<string>>(() => {
    return plan?.prunedNodeIds || new Set();
  }, [plan]);

  const activeLinkIds = useMemo<Set<number>>(() => {
    if (!isSimulating || !plan || !plan.stages[currentStageIndex]) return new Set();
    return new Set(plan.stages[currentStageIndex].activeLinkIds);
  }, [isSimulating, plan, currentStageIndex]);

  const nodeStatusMap = useMemo<Map<string, ComfySimNodeStatus>>(() => {
    const map = new Map<string, ComfySimNodeStatus>();
    if (!raw?.nodes) return map;

    raw.nodes.forEach(n => {
      const id = String(n.id);
      if (!isSimulating) {
        map.set(id, 'idle');
        return;
      }

      if (prunedNodeIds.has(id)) {
        map.set(id, 'pruned');
      } else if (activeNodeIds.has(id)) {
        map.set(id, 'running');
      } else if (completedNodeIds.has(id)) {
        map.set(id, 'completed');
      } else {
        map.set(id, 'queued');
      }
    });

    return map;
  }, [raw?.nodes, isSimulating, prunedNodeIds, activeNodeIds, completedNodeIds]);

  const currentStage = plan?.stages[currentStageIndex];

  return {
    isSimulating,
    playbackState,
    currentStageIndex,
    totalStages: plan?.stages.length || 1,
    samplerProgress,
    speed,
    autoPan,
    autoPanTrigger,
    currentStageTitle: currentStage?.stageTitle || '',
    currentStageDescription: currentStage?.stageDescription || '',
    isSamplerStage: currentStage?.isSampler || false,
    samplerSteps: currentStage?.samplerSteps,

    plan,
    totalActiveNodes: plan?.totalActiveNodes || 0,
    totalPrunedNodes: plan?.totalPrunedNodes || 0,

    activeNodeIds,
    completedNodeIds,
    prunedNodeIds,
    activeLinkIds,
    nodeStatusMap,

    start,
    pause,
    resume,
    togglePlayPause,
    stepForward,
    stepBackward,
    jumpToStage,
    setSpeed: setSpeedState,
    cycleSpeed,
    toggleAutoPan: toggleAutoPanAction,
    close
  };
}
