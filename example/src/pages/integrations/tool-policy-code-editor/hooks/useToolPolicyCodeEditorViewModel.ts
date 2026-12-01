import { useStoreValue } from '@context-action/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createToolCallPlan200 } from '../business/tool-call-plan-200';
import {
  collectPhaseMilestones,
  computeUnifiedLineDiff,
  LIVE_CODING_MODELS,
  LIVE_CODING_PROMPT_PRESETS,
  POLICY_PRESETS,
  POLICY_TIER_META,
  summarizePhases,
  validateNewFilePath,
} from '../business/tool-policy-editor-rules';
import type {
  CodeViewMode,
  InspectorOutputTab,
  PlaybackSpeedId,
  PolicyPresetId,
  PolicyRuleDecision,
  PolicyTier,
  PreviewCompareMode,
  TimelineEntry,
  TimelineFilterId,
  WorkspaceMode,
} from '../business/tool-policy-editor-types';
import { useToolPolicyEditorStore } from '../contexts/ToolPolicyCodeEditorContexts';
import { buildWorkspacePreviewBundle } from '../runtime/toolPolicyEditorPipeline';

export interface CodeEditorLineView {
  readonly lineNumber: number;
  readonly text: string;
  readonly diffKind: 'added' | 'changed' | 'normal';
}

export interface TimelineFilterOption {
  readonly id: TimelineFilterId;
  readonly label: string;
  readonly count: number;
}

export const SPEED_OPTIONS: readonly {
  readonly id: PlaybackSpeedId;
  readonly label: string;
  readonly hint: string;
}[] = [
  { id: '1x', label: '1x', hint: '220ms' },
  { id: '5x', label: '5x', hint: '65ms' },
  { id: '20x', label: '20x', hint: '16ms' },
  { id: 'turbo', label: 'Turbo', hint: '0ms' },
];

export const INSPECTOR_TAB_OPTIONS: readonly {
  readonly id: InspectorOutputTab;
  readonly label: string;
}[] = [
  { id: 'split', label: '분할 보기' },
  { id: 'human', label: '👤 사람용 출력' },
  { id: 'system', label: '⚙️ 시스템 출력' },
];

export const PREVIEW_MODE_OPTIONS: readonly {
  readonly id: PreviewCompareMode;
  readonly label: string;
}[] = [
  { id: 'live', label: '실시간 (After)' },
  { id: 'split-compare', label: '전/후 비교 (Split)' },
  { id: 'before-only', label: '적용 전 (Before)' },
];

export const CODE_VIEW_MODE_OPTIONS: readonly {
  readonly id: CodeViewMode;
  readonly label: string;
}[] = [
  { id: 'live', label: '최신 코드' },
  { id: 'edit', label: '직접 편집' },
  { id: 'before-after-diff', label: '전/후 코드 비교' },
];

export const WORKSPACE_MODE_OPTIONS: readonly {
  readonly id: WorkspaceMode;
  readonly label: string;
}[] = [
  { id: 'simulation', label: '200-Call 시뮬레이션' },
  { id: 'live-coding', label: '실제 AI 코딩' },
];

export const POLICY_DECISION_CHOICES: readonly {
  readonly value: PolicyRuleDecision;
  readonly label: string;
}[] = [
  { value: 'allow', label: 'Allow' },
  { value: 'ask', label: 'Ask' },
  { value: 'deny', label: 'Deny' },
];

export function useToolPolicyCodeEditorViewModel() {
  const workspaceStore = useToolPolicyEditorStore('workspace');
  const playbackStore = useToolPolicyEditorStore('playback');
  const policyStore = useToolPolicyEditorStore('policy');
  const timelineStore = useToolPolicyEditorStore('timeline');
  const approvalStore = useToolPolicyEditorStore('approval');
  const uiStore = useToolPolicyEditorStore('ui');
  const compareStore = useToolPolicyEditorStore('compare');
  const agentStore = useToolPolicyEditorStore('agent');

  const workspace = useStoreValue(workspaceStore);
  const playback = useStoreValue(playbackStore);
  const policy = useStoreValue(policyStore);
  const timeline = useStoreValue(timelineStore);
  const approval = useStoreValue(approvalStore);
  const ui = useStoreValue(uiStore);
  const compare = useStoreValue(compareStore);
  const agent = useStoreValue(agentStore);

  const planSteps = useMemo(() => createToolCallPlan200(), []);

  const maxRevision = useMemo(
    () =>
      workspace.snapshots[workspace.snapshots.length - 1]?.revision ??
      workspace.revision,
    [workspace.revision, workspace.snapshots]
  );

  const beforeSnapshot = useMemo(() => {
    const targetRev = Math.max(
      0,
      Math.min(compare.beforeRevision, maxRevision)
    );
    return (
      workspace.snapshots.find((snap) => snap.revision === targetRev) ??
      workspace.snapshots[0]!
    );
  }, [compare.beforeRevision, maxRevision, workspace.snapshots]);

  const afterSnapshot = useMemo(() => {
    const targetRev =
      compare.afterRevision === null
        ? maxRevision
        : Math.max(0, Math.min(compare.afterRevision, maxRevision));
    return (
      workspace.snapshots.find((snap) => snap.revision === targetRev) ??
      workspace.snapshots[workspace.snapshots.length - 1]!
    );
  }, [compare.afterRevision, maxRevision, workspace.snapshots]);

  const activeFile = useMemo(() => {
    return (
      afterSnapshot.files.find((file) => file.path === ui.selectedPath) ??
      beforeSnapshot.files.find((file) => file.path === ui.selectedPath) ??
      workspace.files.find((file) => file.path === ui.selectedPath) ??
      workspace.files[0]
    );
  }, [
    afterSnapshot.files,
    beforeSnapshot.files,
    ui.selectedPath,
    workspace.files,
  ]);

  const editorLines: readonly CodeEditorLineView[] = useMemo(() => {
    if (!activeFile) return [];
    const activeDiff =
      workspace.activeDiff &&
      workspace.activeDiff.path === activeFile.path &&
      afterSnapshot.revision === maxRevision
        ? workspace.activeDiff
        : null;
    const addedSet = new Set(activeDiff?.addedLines ?? []);
    const changedSet = new Set(activeDiff?.changedLines ?? []);
    const rawLines = activeFile.source.split('\n');
    return rawLines.map((text, idx) => {
      const lineNumber = idx + 1;
      const diffKind = addedSet.has(lineNumber)
        ? 'added'
        : changedSet.has(lineNumber)
          ? 'changed'
          : 'normal';
      return { lineNumber, text, diffKind };
    });
  }, [activeFile, afterSnapshot.revision, maxRevision, workspace.activeDiff]);

  const activeFileUnifiedDiff = useMemo(() => {
    if (!activeFile) {
      return {
        rows: [],
        addedCount: 0,
        removedCount: 0,
        changed: false,
        fileExistedBefore: false,
        fileExistsAfter: false,
      };
    }
    const beforeFile = beforeSnapshot.files.find(
      (file) => file.path === activeFile.path
    );
    const afterFile = afterSnapshot.files.find(
      (file) => file.path === activeFile.path
    );
    const beforeSource = beforeFile?.secret
      ? '[PROTECTED SOURCE REDACTED]'
      : (beforeFile?.source ?? '');
    const afterSource = afterFile?.secret
      ? '[PROTECTED SOURCE REDACTED]'
      : (afterFile?.source ?? '');
    const diff = computeUnifiedLineDiff(beforeSource, afterSource);
    return {
      ...diff,
      fileExistedBefore: Boolean(beforeFile),
      fileExistsAfter: Boolean(afterFile),
    };
  }, [activeFile, afterSnapshot.files, beforeSnapshot.files]);

  // Apply unsaved manual draft overlay onto the live preview without mutating snapshots yet
  const effectiveAfterFiles = useMemo(() => {
    const draft = ui.manualDraft;
    if (!draft || compare.afterRevision !== null) {
      return afterSnapshot.files;
    }
    return afterSnapshot.files.map((file) =>
      file.path === draft.path && !file.secret
        ? { ...file, source: draft.source }
        : file
    );
  }, [afterSnapshot.files, compare.afterRevision, ui.manualDraft]);

  const draftSourceValue = useMemo(() => {
    if (!activeFile) return '';
    if (ui.manualDraft && ui.manualDraft.path === activeFile.path) {
      return ui.manualDraft.source;
    }
    return activeFile.source;
  }, [activeFile, ui.manualDraft]);

  const draftLineCount = useMemo(
    () =>
      draftSourceValue.length === 0 ? 1 : draftSourceValue.split('\n').length,
    [draftSourceValue]
  );

  const isDraftDirty = Boolean(
    activeFile &&
      ui.manualDraft &&
      ui.manualDraft.path === activeFile.path &&
      ui.manualDraft.source !== activeFile.source
  );

  const isActiveFileProtected = Boolean(activeFile?.protected);
  const isActiveFileSecret = Boolean(activeFile?.secret);

  const validateNewFileName = useCallback(
    (rawPath: string) =>
      validateNewFilePath(
        rawPath,
        workspace.files.map((f) => f.path)
      ),
    [workspace.files]
  );

  // Throttle preview srcDoc updates while high-speed 200-step playback runs,
  // flushing immediately whenever settled/replaying/scrubbing or editing manually.
  const [afterPreviewHtml, setAfterPreviewHtml] = useState<string>(
    () =>
      buildWorkspacePreviewBundle(effectiveAfterFiles, afterSnapshot.revision)
        .html
  );
  const lastPreviewRenderAtRef = useRef(0);

  useEffect(() => {
    if (!ui.previewEnabled) return;
    const isTypingDraft = Boolean(
      ui.manualDraft && compare.afterRevision === null
    );
    const settled =
      !isTypingDraft &&
      (playback.status !== 'running' ||
        compare.replayMode !== 'idle' ||
        compare.afterRevision !== null ||
        playback.speed === '1x' ||
        playback.speed === '5x');
    const throttleMs = isTypingDraft ? 140 : 120;
    const elapsed = Date.now() - lastPreviewRenderAtRef.current;

    if (settled || elapsed >= throttleMs) {
      lastPreviewRenderAtRef.current = Date.now();
      setAfterPreviewHtml(
        buildWorkspacePreviewBundle(effectiveAfterFiles, afterSnapshot.revision)
          .html
      );
      return;
    }

    const timer = globalThis.setTimeout(() => {
      lastPreviewRenderAtRef.current = Date.now();
      setAfterPreviewHtml(
        buildWorkspacePreviewBundle(effectiveAfterFiles, afterSnapshot.revision)
          .html
      );
    }, throttleMs - elapsed);
    return () => globalThis.clearTimeout(timer);
  }, [
    afterSnapshot.revision,
    compare.afterRevision,
    compare.replayMode,
    effectiveAfterFiles,
    playback.speed,
    playback.status,
    ui.manualDraft,
    ui.previewEnabled,
  ]);

  const beforePreviewHtml = useMemo(() => {
    if (
      !ui.previewEnabled ||
      (compare.previewMode === 'live' && compare.replayMode !== 'ab-flip')
    ) {
      return '';
    }
    return buildWorkspacePreviewBundle(
      beforeSnapshot.files,
      beforeSnapshot.revision
    ).html;
  }, [
    beforeSnapshot.files,
    beforeSnapshot.revision,
    compare.previewMode,
    compare.replayMode,
    ui.previewEnabled,
  ]);

  const phaseMilestones = useMemo(
    () => collectPhaseMilestones(workspace.snapshots),
    [workspace.snapshots]
  );

  const phaseSummaries = useMemo(
    () => summarizePhases(planSteps, timeline.entries),
    [planSteps, timeline.entries]
  );

  const filterOptions: readonly TimelineFilterOption[] = useMemo(
    () => [
      { id: 'all', label: '전체', count: timeline.entries.length },
      { id: 'allowed', label: '자동 허용', count: timeline.totalAllowed },
      { id: 'approved', label: '수동 승인', count: timeline.totalApproved },
      {
        id: 'denied',
        label: '거절/차단',
        count: timeline.totalDenied + timeline.totalBlockedGuard,
      },
      { id: 'failed', label: '실패', count: timeline.totalFailed },
    ],
    [timeline]
  );

  const filteredTimelineEntries: readonly TimelineEntry[] = useMemo(() => {
    if (ui.timelineFilter === 'all') return timeline.entries;
    if (ui.timelineFilter === 'denied') {
      return timeline.entries.filter(
        (entry) => entry.status === 'denied' || entry.status === 'blocked-guard'
      );
    }
    return timeline.entries.filter(
      (entry) => entry.status === ui.timelineFilter
    );
  }, [timeline.entries, ui.timelineFilter]);

  const selectedCallEntry = useMemo(() => {
    if (!timeline.entries.length) return null;
    if (ui.selectedCallId) {
      const found = timeline.entries.find(
        (entry) => entry.callId === ui.selectedCallId
      );
      if (found) return found;
    }
    return timeline.entries[timeline.entries.length - 1] ?? null;
  }, [timeline.entries, ui.selectedCallId]);

  const formattedObservationJson = useMemo(() => {
    if (!selectedCallEntry?.observationJson) return null;
    try {
      return JSON.stringify(
        JSON.parse(selectedCallEntry.observationJson),
        null,
        2
      );
    } catch {
      return selectedCallEntry.observationJson;
    }
  }, [selectedCallEntry]);

  const nextUpcomingStep = useMemo(() => {
    if (playback.currentIndex >= planSteps.length) return null;
    return planSteps[playback.currentIndex] ?? null;
  }, [playback.currentIndex, planSteps]);

  const policyPresets = useMemo(
    () =>
      Object.values(
        POLICY_PRESETS
      ) as readonly (typeof POLICY_PRESETS)[PolicyPresetId][],
    []
  );

  const policyTiers = useMemo(
    () =>
      (
        ['read', 'patch', 'structural', 'destructive'] as readonly PolicyTier[]
      ).map((tier) => ({
        ...POLICY_TIER_META[tier],
        decision: policy.rules[tier],
      })),
    [policy.rules]
  );

  const progressPercent = Math.round(
    (playback.currentIndex / Math.max(1, playback.totalCalls)) * 100
  );

  const elapsedMs = useMemo(() => {
    if (!playback.startedAt) return 0;
    const end = playback.finishedAt ?? Date.now();
    return Math.max(0, end - playback.startedAt);
  }, [playback.finishedAt, playback.startedAt, playback.currentIndex]);

  return {
    workspace,
    playback,
    policy,
    timeline,
    pendingApprovals: approval.pending,
    resolvedApprovalCount: approval.resolvedCount,
    lastDecisionFeedback: approval.lastDecisionFeedback,
    decisionReceipts: approval.decisionReceipts,
    inspectorTabOptions: INSPECTOR_TAB_OPTIONS,
    previewModeOptions: PREVIEW_MODE_OPTIONS,
    codeViewModeOptions: CODE_VIEW_MODE_OPTIONS,
    workspaceModeOptions: WORKSPACE_MODE_OPTIONS,
    liveCodingModels: LIVE_CODING_MODELS,
    liveCodingPromptPresets: LIVE_CODING_PROMPT_PRESETS,
    ui,
    compare,
    agent,
    draftSourceValue,
    draftLineCount,
    isDraftDirty,
    isActiveFileProtected,
    isActiveFileSecret,
    validateNewFileName,
    maxRevision,
    beforeSnapshot,
    afterSnapshot,
    phaseMilestones,
    activeFile,
    editorLines,
    activeFileUnifiedDiff,
    previewHtml: afterPreviewHtml,
    beforePreviewHtml,
    afterPreviewHtml,
    phaseSummaries,
    filterOptions,
    filteredTimelineEntries,
    selectedCallEntry,
    formattedObservationJson,
    nextUpcomingStep,
    policyPresets,
    policyTiers,
    speedOptions: SPEED_OPTIONS,
    decisionChoices: POLICY_DECISION_CHOICES,
    progressPercent,
    elapsedMs,
  };
}
