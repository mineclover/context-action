export type PolicyTier = 'read' | 'patch' | 'structural' | 'destructive';

export type PolicyRuleDecision = 'allow' | 'ask' | 'deny';

export type PolicyPresetId = 'balanced' | 'strict-audit' | 'autonomous-sandbox';

export type PolicyRuleMap = Record<PolicyTier, PolicyRuleDecision>;

export type PlaybackSpeedId = '1x' | '5x' | '20x' | 'turbo';

export type PlaybackStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'awaiting-approval'
  | 'completed'
  | 'aborted';

export type ToolEditorName =
  | 'workspace.listFiles'
  | 'workspace.readFile'
  | 'quality.runCheck'
  | 'editor.applyPatch'
  | 'editor.insertBlock'
  | 'editor.writeFile'
  | 'style.updateToken'
  | 'workspace.createFile'
  | 'config.updateRuntimePolicy'
  | 'workspace.deleteFile';

export interface ToolCallPlanStep {
  readonly index: number;
  readonly callId: string;
  readonly phaseId: number;
  readonly phaseLabel: string;
  readonly toolName: ToolEditorName;
  readonly tier: PolicyTier;
  readonly targetPath: string;
  readonly summary: string;
  readonly rationale: string;
  readonly arguments: Record<string, unknown>;
}

export interface FileDiffHighlight {
  readonly path: string;
  readonly stepIndex: number;
  readonly callId: string;
  readonly toolName: ToolEditorName;
  readonly addedLines: readonly number[];
  readonly changedLines: readonly number[];
  readonly removedCount: number;
  readonly addedCount: number;
  readonly anchorLine: number;
  readonly timestamp: number;
}

export type TimelineStatus =
  | 'allowed'
  | 'approved'
  | 'denied'
  | 'blocked-guard'
  | 'failed';

export type PolicyDecisionSource =
  | 'tier-rule'
  | 'session-tool'
  | 'session-tier'
  | 'auto-remaining'
  | 'human-approval'
  | 'protected-path-guard'
  | 'manual-direct';

export type DecisionOutcomeCode =
  | 'TOOL_APPROVED'
  | 'TOOL_AUTO_ALLOWED'
  | 'TOOL_POLICY_DENIED'
  | 'TOOL_GUARD_BLOCKED'
  | 'TOOL_EXECUTION_FAILED';

export type InspectorOutputTab = 'split' | 'human' | 'system';

export type PreviewCompareMode = 'live' | 'split-compare' | 'before-only';

export type CodeViewMode = 'live' | 'edit' | 'before-after-diff';

export type CompareReplayMode = 'idle' | 'progression' | 'ab-flip';

export type WorkspaceMode = 'simulation' | 'live-coding';

export type LiveCodingStatus =
  | 'idle'
  | 'running'
  | 'awaiting-approval'
  | 'error';

export interface LiveCodingTurn {
  readonly id: string;
  readonly prompt: string;
  readonly reply: string;
  readonly model: string;
  readonly toolCallCount: number;
  readonly beforeRevision: number;
  readonly afterRevision: number;
  readonly error?: string;
  readonly timestamp: number;
}

export interface WorkspaceRevisionSnapshot {
  readonly revision: number;
  readonly stepIndex: number;
  readonly callId: string;
  readonly phaseId: number;
  readonly phaseLabel: string;
  readonly toolName: ToolEditorName | 'seed';
  readonly targetPath: string;
  readonly summary: string;
  readonly files: readonly EditorWorkspaceFile[];
}

export interface UnifiedDiffRow {
  readonly kind: 'context' | 'removed' | 'added';
  readonly beforeLine: number | null;
  readonly afterLine: number | null;
  readonly text: string;
}

export interface PhaseMilestone {
  readonly id: string;
  readonly label: string;
  readonly revision: number;
}

export interface HumanCallOutput {
  readonly verdictLabel: string;
  readonly actionSummary: string;
  readonly workspaceEffect: string;
  readonly policyExplanation: string;
  readonly sessionEffect?: string;
}

export interface SystemCallOutput {
  readonly outcomeCode: DecisionOutcomeCode;
  readonly toolCallId: string;
  readonly toolName: ToolEditorName;
  readonly tier: PolicyTier;
  readonly policySource: PolicyDecisionSource;
  readonly revision: number;
  readonly durationMs: number;
  readonly errorCode?: string;
  readonly errorMessage?: string;
  readonly structuredResultJson?: string;
  readonly observationJson?: string;
}

export interface DecisionFeedbackReceipt {
  readonly id: string;
  readonly callId: string;
  readonly stepIndex: number;
  readonly toolName: ToolEditorName;
  readonly targetPath: string;
  readonly outcomeCode: Extract<
    DecisionOutcomeCode,
    'TOOL_APPROVED' | 'TOOL_POLICY_DENIED' | 'TOOL_GUARD_BLOCKED'
  >;
  readonly scope?: ApprovalScope;
  readonly humanTitle: string;
  readonly humanDetail: string;
  readonly sessionRuleNote?: string;
  readonly systemTag: string;
  readonly timestamp: number;
}

export interface TimelineEntry {
  readonly index: number;
  readonly callId: string;
  readonly phaseId: number;
  readonly phaseLabel: string;
  readonly toolName: ToolEditorName;
  readonly tier: PolicyTier;
  readonly targetPath: string;
  readonly summary: string;
  readonly status: TimelineStatus;
  readonly outcomeCode: DecisionOutcomeCode;
  readonly policySource: PolicyDecisionSource;
  readonly durationMs: number;
  readonly revision: number;
  readonly beforeRevision: number;
  readonly afterRevision: number;
  readonly errorCode?: string;
  readonly message?: string;
  readonly observationJson?: string;
  readonly diffBadge?: string;
  readonly humanOutput: HumanCallOutput;
  readonly systemOutput: SystemCallOutput;
}

export type TimelineFilterId =
  | 'all'
  | 'allowed'
  | 'approved'
  | 'denied'
  | 'failed';

export interface PolicySessionOverrides {
  readonly allowedTools: readonly string[];
  readonly allowedTiers: readonly PolicyTier[];
  readonly autoApproveRemaining: boolean;
}

export interface EditorWorkspaceFile {
  readonly path: string;
  readonly language: string;
  readonly source: string;
  readonly kind: 'text';
  readonly protected?: boolean;
  readonly secret?: boolean;
  readonly origin?: 'seed' | 'created';
  readonly lastCallId?: string;
}

export interface PendingApprovalView {
  readonly id: string;
  readonly toolCallId: string;
  readonly stepIndex: number;
  readonly phaseLabel: string;
  readonly name: ToolEditorName;
  readonly tier: PolicyTier;
  readonly targetPath: string;
  readonly summary: string;
  readonly rationale: string;
  readonly approveEffectHint: string;
  readonly denyEffectHint: string;
  readonly argumentKeys: readonly string[];
  readonly safeArgumentPreview?: string;
  readonly source: string;
  readonly mode: string;
  readonly createdAt: number;
}

export type ApprovalScope =
  | 'once'
  | 'tool-session'
  | 'tier-session'
  | 'all-remaining';

export interface PhaseProgressSummary {
  readonly phaseId: number;
  readonly phaseLabel: string;
  readonly total: number;
  readonly completed: number;
  readonly allowed: number;
  readonly approved: number;
  readonly deniedOrBlocked: number;
  readonly failed: number;
}
