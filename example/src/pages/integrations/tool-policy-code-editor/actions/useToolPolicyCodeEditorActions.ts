import { useCallback } from 'react';
import type {
  ApprovalScope,
  CodeViewMode,
  InspectorOutputTab,
  PlaybackSpeedId,
  PolicyPresetId,
  PolicyRuleDecision,
  PolicyTier,
  PreviewCompareMode,
  TimelineFilterId,
  WorkspaceMode,
} from '../business/tool-policy-editor-types';
import {
  useToolPolicyBusinessAction,
  useToolPolicyLayoutAction,
} from '../contexts/ToolPolicyCodeEditorContexts';

export function useToolPolicyCodeEditorActions() {
  const dispatchBusiness = useToolPolicyBusinessAction();
  const dispatchLayout = useToolPolicyLayoutAction();

  const startReplay = useCallback(() => {
    void dispatchBusiness('startReplay');
  }, [dispatchBusiness]);

  const pauseReplay = useCallback(() => {
    void dispatchBusiness('pauseReplay');
  }, [dispatchBusiness]);

  const stepOnce = useCallback(() => {
    void dispatchBusiness('stepOnce');
  }, [dispatchBusiness]);

  const abortReplay = useCallback(() => {
    void dispatchBusiness('abortReplay');
  }, [dispatchBusiness]);

  const resetWorkspace = useCallback(() => {
    void dispatchBusiness('resetWorkspace');
  }, [dispatchBusiness]);

  const applyPolicyPreset = useCallback(
    (preset: PolicyPresetId) => {
      void dispatchBusiness('applyPolicyPreset', { preset });
    },
    [dispatchBusiness]
  );

  const setTierPolicy = useCallback(
    (tier: PolicyTier, decision: PolicyRuleDecision) => {
      void dispatchBusiness('setTierPolicy', { tier, decision });
    },
    [dispatchBusiness]
  );

  const setPlaybackSpeed = useCallback(
    (speed: PlaybackSpeedId) => {
      void dispatchBusiness('setPlaybackSpeed', { speed });
    },
    [dispatchBusiness]
  );

  const resolveApproval = useCallback(
    (approvalId: string, decision: 'allow' | 'deny', scope: ApprovalScope) => {
      void dispatchBusiness('resolveApproval', {
        approvalId,
        decision,
        scope,
      });
    },
    [dispatchBusiness]
  );

  const clearSessionOverrides = useCallback(() => {
    void dispatchBusiness('clearSessionOverrides');
  }, [dispatchBusiness]);

  const saveManualFileEdit = useCallback(
    (path: string, source: string, summary?: string) => {
      void dispatchBusiness('saveManualFileEdit', {
        path,
        source,
        ...(summary === undefined ? {} : { summary }),
      });
    },
    [dispatchBusiness]
  );

  const createManualFile = useCallback(
    (path: string, language?: string, source?: string) => {
      void dispatchBusiness('createManualFile', {
        path,
        ...(language === undefined ? {} : { language }),
        ...(source === undefined ? {} : { source }),
      });
    },
    [dispatchBusiness]
  );

  const deleteManualFile = useCallback(
    (path: string) => {
      void dispatchBusiness('deleteManualFile', { path });
    },
    [dispatchBusiness]
  );

  const runLiveCodingPrompt = useCallback(
    (prompt: string, model?: string) => {
      void dispatchBusiness('runLiveCodingPrompt', {
        prompt,
        ...(model === undefined ? {} : { model }),
      });
    },
    [dispatchBusiness]
  );

  const stopLiveCodingPrompt = useCallback(() => {
    void dispatchBusiness('stopLiveCodingPrompt');
  }, [dispatchBusiness]);

  const saveOpenRouterKey = useCallback(
    (apiKey: string) => {
      void dispatchBusiness('saveOpenRouterKey', { apiKey });
    },
    [dispatchBusiness]
  );

  const clearOpenRouterKey = useCallback(() => {
    void dispatchBusiness('clearOpenRouterKey');
  }, [dispatchBusiness]);

  const setAgentModel = useCallback(
    (model: string) => {
      void dispatchBusiness('setAgentModel', { model });
    },
    [dispatchBusiness]
  );

  const selectFile = useCallback(
    (path: string) => {
      void dispatchLayout('selectFile', { path });
    },
    [dispatchLayout]
  );

  const selectTimelineCall = useCallback(
    (callId: string | null) => {
      void dispatchLayout('selectTimelineCall', { callId });
    },
    [dispatchLayout]
  );

  const setTimelineFilter = useCallback(
    (filter: TimelineFilterId) => {
      void dispatchLayout('setTimelineFilter', { filter });
    },
    [dispatchLayout]
  );

  const setFollowActiveFile = useCallback(
    (enabled: boolean) => {
      void dispatchLayout('setFollowActiveFile', { enabled });
    },
    [dispatchLayout]
  );

  const setPreviewEnabled = useCallback(
    (enabled: boolean) => {
      void dispatchLayout('setPreviewEnabled', { enabled });
    },
    [dispatchLayout]
  );

  const setInspectorTab = useCallback(
    (tab: InspectorOutputTab) => {
      void dispatchLayout('setInspectorTab', { tab });
    },
    [dispatchLayout]
  );

  const dismissDecisionFeedback = useCallback(() => {
    void dispatchLayout('dismissDecisionFeedback');
  }, [dispatchLayout]);

  const setPreviewCompareMode = useCallback(
    (mode: PreviewCompareMode) => {
      void dispatchLayout('setPreviewCompareMode', { mode });
    },
    [dispatchLayout]
  );

  const setCodeViewMode = useCallback(
    (mode: CodeViewMode) => {
      void dispatchLayout('setCodeViewMode', { mode });
    },
    [dispatchLayout]
  );

  const setWorkspaceMode = useCallback(
    (mode: WorkspaceMode) => {
      void dispatchLayout('setWorkspaceMode', { mode });
    },
    [dispatchLayout]
  );

  const setManualDraft = useCallback(
    (draft: { path: string; source: string } | null) => {
      void dispatchLayout('setManualDraft', { draft });
    },
    [dispatchLayout]
  );

  const setCompareRange = useCallback(
    (
      beforeRevision: number,
      afterRevision: number | null,
      label?: string | null
    ) => {
      void dispatchLayout('setCompareRange', {
        beforeRevision,
        afterRevision,
        ...(label === undefined ? {} : { label }),
      });
    },
    [dispatchLayout]
  );

  const compareSelectedCall = useCallback(
    (callId: string) => {
      void dispatchLayout('compareSelectedCall', { callId });
    },
    [dispatchLayout]
  );

  const startCompareReplay = useCallback(
    (mode: 'progression' | 'ab-flip') => {
      void dispatchLayout('startCompareReplay', { mode });
    },
    [dispatchLayout]
  );

  const stopCompareReplay = useCallback(() => {
    void dispatchLayout('stopCompareReplay');
  }, [dispatchLayout]);

  const flipBeforeAfter = useCallback(() => {
    void dispatchLayout('flipBeforeAfter');
  }, [dispatchLayout]);

  return {
    startReplay,
    pauseReplay,
    stepOnce,
    abortReplay,
    resetWorkspace,
    applyPolicyPreset,
    setTierPolicy,
    setPlaybackSpeed,
    resolveApproval,
    clearSessionOverrides,
    saveManualFileEdit,
    createManualFile,
    deleteManualFile,
    runLiveCodingPrompt,
    stopLiveCodingPrompt,
    saveOpenRouterKey,
    clearOpenRouterKey,
    setAgentModel,
    selectFile,
    selectTimelineCall,
    setTimelineFilter,
    setFollowActiveFile,
    setPreviewEnabled,
    setInspectorTab,
    dismissDecisionFeedback,
    setPreviewCompareMode,
    setCodeViewMode,
    setWorkspaceMode,
    setManualDraft,
    setCompareRange,
    compareSelectedCall,
    startCompareReplay,
    stopCompareReplay,
    flipBeforeAfter,
  };
}
