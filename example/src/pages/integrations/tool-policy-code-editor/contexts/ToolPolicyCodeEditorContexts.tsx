import type { ActionPayloadMap } from '@context-action/core';
import type { PreviewDiagnostic } from '@context-action/live-code-editor';
import { createActionContext, createStoreContext } from '@context-action/react';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useRef } from 'react';
import { INITIAL_WORKSPACE_FILES } from '../business/tool-call-plan-200';
import {
  INITIAL_POLICY_OVERRIDES,
  POLICY_PRESETS,
} from '../business/tool-policy-editor-rules';
import type {
  ApprovalScope,
  CodeViewMode,
  CompareReplayMode,
  DecisionFeedbackReceipt,
  EditorWorkspaceFile,
  FileDiffHighlight,
  InspectorOutputTab,
  LiveCodingStatus,
  LiveCodingTurn,
  PendingApprovalView,
  PlaybackSpeedId,
  PlaybackStatus,
  PolicyDecisionSource,
  PolicyPresetId,
  PolicyRuleDecision,
  PolicyRuleMap,
  PolicySessionOverrides,
  PolicyTier,
  PreviewCompareMode,
  TimelineEntry,
  TimelineFilterId,
  WorkspaceMode,
  WorkspaceRevisionSnapshot,
} from '../business/tool-policy-editor-types';
import {
  buildWorkspacePreviewBundle,
  createToolPolicyEditorRuntime,
  type ToolPolicyEditorRuntime,
} from '../runtime/toolPolicyEditorPipeline';

export interface ToolPolicyEditorBusinessActions extends ActionPayloadMap {
  startReplay: undefined;
  pauseReplay: undefined;
  stepOnce: undefined;
  abortReplay: undefined;
  resetWorkspace: undefined;
  applyPolicyPreset: { preset: PolicyPresetId };
  setTierPolicy: { tier: PolicyTier; decision: PolicyRuleDecision };
  setPlaybackSpeed: { speed: PlaybackSpeedId };
  resolveApproval: {
    approvalId: string;
    decision: 'allow' | 'deny';
    scope: ApprovalScope;
  };
  clearSessionOverrides: undefined;
  saveManualFileEdit: {
    path: string;
    source: string;
    summary?: string;
  };
  createManualFile: {
    path: string;
    language?: string;
    source?: string;
  };
  deleteManualFile: { path: string };
  runLiveCodingPrompt: { prompt: string; model?: string };
  stopLiveCodingPrompt: undefined;
  saveOpenRouterKey: { apiKey: string };
  clearOpenRouterKey: undefined;
  setAgentModel: { model: string };
}

export interface ToolPolicyEditorLayoutActions extends ActionPayloadMap {
  selectFile: { path: string };
  selectTimelineCall: { callId: string | null };
  setTimelineFilter: { filter: TimelineFilterId };
  setFollowActiveFile: { enabled: boolean };
  setPreviewEnabled: { enabled: boolean };
  setInspectorTab: { tab: InspectorOutputTab };
  dismissDecisionFeedback: undefined;
  setPreviewCompareMode: { mode: PreviewCompareMode };
  setCodeViewMode: { mode: CodeViewMode };
  setWorkspaceMode: { mode: WorkspaceMode };
  setManualDraft: { draft: { path: string; source: string } | null };
  setCompareRange: {
    beforeRevision: number;
    afterRevision: number | null;
    label?: string | null;
  };
  compareSelectedCall: { callId: string };
  startCompareReplay: { mode: 'progression' | 'ab-flip' };
  stopCompareReplay: undefined;
  flipBeforeAfter: undefined;
}

export interface WorkspaceStoreState {
  files: EditorWorkspaceFile[];
  revision: number;
  activeDiff: FileDiffHighlight | null;
  diagnostics: PreviewDiagnostic[];
  snapshots: WorkspaceRevisionSnapshot[];
}

export interface CompareStoreState {
  previewMode: PreviewCompareMode;
  codeMode: CodeViewMode;
  beforeRevision: number;
  afterRevision: number | null;
  replayMode: CompareReplayMode;
  abShowing: 'before' | 'after';
  activeCallLabel: string | null;
}

export interface PlaybackStoreState {
  status: PlaybackStatus;
  currentIndex: number;
  totalCalls: number;
  speed: PlaybackSpeedId;
  startedAt: number | null;
  finishedAt: number | null;
  activeCallId: string | null;
}

export interface PolicyStoreState {
  preset: PolicyPresetId;
  rules: PolicyRuleMap;
  overrides: PolicySessionOverrides;
  lastGuardBanner: string | null;
}

export interface TimelineStoreState {
  entries: TimelineEntry[];
  totalAllowed: number;
  totalApproved: number;
  totalDenied: number;
  totalBlockedGuard: number;
  totalFailed: number;
}

export interface ApprovalStoreState {
  pending: PendingApprovalView[];
  resolvedCount: number;
  lastDecisionFeedback: DecisionFeedbackReceipt | null;
  decisionReceipts: DecisionFeedbackReceipt[];
}

export interface UiStoreState {
  selectedPath: string;
  selectedCallId: string | null;
  timelineFilter: TimelineFilterId;
  followActiveFile: boolean;
  previewEnabled: boolean;
  inspectorTab: InspectorOutputTab;
  manualDraft: { path: string; source: string } | null;
}

export interface AgentStoreState {
  workspaceMode: WorkspaceMode;
  status: LiveCodingStatus;
  model: string;
  hasApiKey: boolean;
  maskedApiKey: string;
  turns: LiveCodingTurn[];
  lastError: string | null;
  activeCallCount: number;
}

export interface ToolPolicyEditorStores {
  workspace: WorkspaceStoreState;
  playback: PlaybackStoreState;
  policy: PolicyStoreState;
  timeline: TimelineStoreState;
  approval: ApprovalStoreState;
  ui: UiStoreState;
  compare: CompareStoreState;
  agent: AgentStoreState;
}

const initialPreview = buildWorkspacePreviewBundle(INITIAL_WORKSPACE_FILES, 0);

const createInitialSeedSnapshot = (): WorkspaceRevisionSnapshot => ({
  revision: 0,
  stepIndex: 0,
  callId: 'call-000',
  phaseId: 0,
  phaseLabel: '0. Initial Workspace Seed',
  toolName: 'seed',
  targetPath: 'index.html',
  summary: '초기 시드 워크스페이스 (200-step 편집 적용 전)',
  files: INITIAL_WORKSPACE_FILES.map((file) => ({ ...file })),
});

const INITIAL_WORKSPACE_STATE: WorkspaceStoreState = {
  files: INITIAL_WORKSPACE_FILES.map((file) => ({ ...file })),
  revision: 0,
  activeDiff: null,
  diagnostics: initialPreview.diagnostics,
  snapshots: [createInitialSeedSnapshot()],
};

const INITIAL_COMPARE_STATE: CompareStoreState = {
  previewMode: 'live',
  codeMode: 'live',
  beforeRevision: 0,
  afterRevision: null,
  replayMode: 'idle',
  abShowing: 'after',
  activeCallLabel: null,
};

const INITIAL_PLAYBACK_STATE: PlaybackStoreState = {
  status: 'idle',
  currentIndex: 0,
  totalCalls: 200,
  speed: '5x',
  startedAt: null,
  finishedAt: null,
  activeCallId: null,
};

const INITIAL_POLICY_STATE: PolicyStoreState = {
  preset: 'balanced',
  rules: { ...POLICY_PRESETS.balanced.rules },
  overrides: { ...INITIAL_POLICY_OVERRIDES },
  lastGuardBanner: null,
};

const INITIAL_TIMELINE_STATE: TimelineStoreState = {
  entries: [],
  totalAllowed: 0,
  totalApproved: 0,
  totalDenied: 0,
  totalBlockedGuard: 0,
  totalFailed: 0,
};

const INITIAL_APPROVAL_STATE: ApprovalStoreState = {
  pending: [],
  resolvedCount: 0,
  lastDecisionFeedback: null,
  decisionReceipts: [],
};

const INITIAL_UI_STATE: UiStoreState = {
  selectedPath: 'index.html',
  selectedCallId: null,
  timelineFilter: 'all',
  followActiveFile: true,
  previewEnabled: true,
  inspectorTab: 'human',
  manualDraft: null,
};

const INITIAL_AGENT_STATE: AgentStoreState = {
  workspaceMode: 'simulation',
  status: 'idle',
  model: 'openai/gpt-4.1-mini',
  hasApiKey: false,
  maskedApiKey: '',
  turns: [],
  lastError: null,
  activeCallCount: 0,
};

export interface PolicyDecisionRecord {
  readonly source: PolicyDecisionSource;
  readonly reason: string;
  readonly wasHumanDecision: boolean;
  readonly scope?: ApprovalScope;
}

export const {
  Provider: ToolPolicyBusinessActionProvider,
  useActionDispatch: useToolPolicyBusinessAction,
  useActionGuard: useToolPolicyBusinessGuard,
  useActionCommandHandler: useToolPolicyBusinessCommandHandler,
  useActionObserver: useToolPolicyBusinessObserver,
} = createActionContext<ToolPolicyEditorBusinessActions>(
  'ToolPolicyEditorBusiness'
);

export const {
  Provider: ToolPolicyLayoutActionProvider,
  useActionDispatch: useToolPolicyLayoutAction,
  useActionCommandHandler: useToolPolicyLayoutCommandHandler,
} = createActionContext<ToolPolicyEditorLayoutActions>(
  'ToolPolicyEditorLayout'
);

export const {
  Provider: ToolPolicyEditorStoreProvider,
  useStore: useToolPolicyEditorStore,
} = createStoreContext<ToolPolicyEditorStores>('ToolPolicyEditorStores', {
  workspace: {
    initialValue: INITIAL_WORKSPACE_STATE,
    strategy: 'reference',
    description: 'Editable multi-file code workspace and latest line diff.',
  },
  playback: {
    initialValue: INITIAL_PLAYBACK_STATE,
    strategy: 'shallow',
    description: '200-step replay cursor, speed preset, and lifecycle status.',
  },
  policy: {
    initialValue: INITIAL_POLICY_STATE,
    strategy: 'reference',
    description: 'Tier policy matrix and session-scoped approval overrides.',
  },
  timeline: {
    initialValue: INITIAL_TIMELINE_STATE,
    strategy: 'reference',
    description: 'Bounded 200-call execution ledger and verdict aggregates.',
  },
  approval: {
    initialValue: INITIAL_APPROVAL_STATE,
    strategy: 'reference',
    description: 'Pending approval snapshots bridged from ToolApprovalQueue.',
  },
  ui: {
    initialValue: INITIAL_UI_STATE,
    strategy: 'shallow',
    description: 'Editor file focus, timeline filter, and preview toggle.',
  },
  compare: {
    initialValue: INITIAL_COMPARE_STATE,
    strategy: 'shallow',
    description:
      'Before/after comparison revisions, view modes, and replay state.',
  },
  agent: {
    initialValue: INITIAL_AGENT_STATE,
    strategy: 'reference',
    description:
      'Live AI coding mode, OpenRouter browser key presence, and conversation turns.',
  },
});

export interface RuntimeControllerInstance {
  readonly runtime: ToolPolicyEditorRuntime;
  readonly policyDecisionByCallId: Map<string, PolicyDecisionRecord>;
  readonly lastDiffByCallId: Map<string, FileDiffHighlight>;
  readonly getInitialWorkspaceState: () => WorkspaceStoreState;
  readonly getInitialPlaybackState: () => PlaybackStoreState;
  readonly getInitialPolicyState: (preset?: PolicyPresetId) => PolicyStoreState;
  readonly getInitialTimelineState: () => TimelineStoreState;
  readonly getInitialApprovalState: () => ApprovalStoreState;
  readonly getInitialCompareState: () => CompareStoreState;
}

export function ToolPolicyCodeEditorContextProvider({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <ToolPolicyBusinessActionProvider>
      <ToolPolicyLayoutActionProvider>
        <ToolPolicyEditorStoreProvider>
          {children}
        </ToolPolicyEditorStoreProvider>
      </ToolPolicyLayoutActionProvider>
    </ToolPolicyBusinessActionProvider>
  );
}

export function useRuntimeControllerInstance(): RuntimeControllerInstance {
  const ref = useRef<RuntimeControllerInstance | null>(null);
  if (!ref.current) {
    const runtime = createToolPolicyEditorRuntime();
    ref.current = {
      runtime,
      policyDecisionByCallId: new Map(),
      lastDiffByCallId: new Map(),
      getInitialWorkspaceState: () => ({
        files: INITIAL_WORKSPACE_FILES.map((file) => ({ ...file })),
        revision: 0,
        activeDiff: null,
        diagnostics: initialPreview.diagnostics,
        snapshots: [createInitialSeedSnapshot()],
      }),
      getInitialPlaybackState: () => ({ ...INITIAL_PLAYBACK_STATE }),
      getInitialPolicyState: (preset = 'balanced') => ({
        preset,
        rules: { ...POLICY_PRESETS[preset].rules },
        overrides: { ...INITIAL_POLICY_OVERRIDES },
        lastGuardBanner: null,
      }),
      getInitialTimelineState: () => ({ ...INITIAL_TIMELINE_STATE }),
      getInitialApprovalState: () => ({ ...INITIAL_APPROVAL_STATE }),
      getInitialCompareState: () => ({ ...INITIAL_COMPARE_STATE }),
    };
  }
  const instance = useMemo(() => ref.current!, []);
  useEffect(() => {
    return () => {
      instance.runtime.approvalQueue.denyAll();
      instance.runtime.clearObservations();
    };
  }, [instance]);
  return instance;
}
