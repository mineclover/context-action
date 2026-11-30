import type {
  ApprovalScope,
  DecisionFeedbackReceipt,
  DecisionOutcomeCode,
  FileDiffHighlight,
  HumanCallOutput,
  PhaseMilestone,
  PhaseProgressSummary,
  PlaybackSpeedId,
  PolicyDecisionSource,
  PolicyPresetId,
  PolicyRuleDecision,
  PolicyRuleMap,
  PolicySessionOverrides,
  PolicyTier,
  SystemCallOutput,
  TimelineEntry,
  TimelineStatus,
  ToolCallPlanStep,
  ToolEditorName,
  UnifiedDiffRow,
  WorkspaceRevisionSnapshot,
} from './tool-policy-editor-types';

export const TOOL_TIER_MAP: Readonly<Record<ToolEditorName, PolicyTier>> = {
  'workspace.listFiles': 'read',
  'workspace.readFile': 'read',
  'quality.runCheck': 'read',
  'editor.applyPatch': 'patch',
  'editor.insertBlock': 'patch',
  'editor.writeFile': 'patch',
  'style.updateToken': 'patch',
  'workspace.createFile': 'structural',
  'config.updateRuntimePolicy': 'structural',
  'workspace.deleteFile': 'destructive',
};

export const PROTECTED_DELETE_PATHS: ReadonlySet<string> = new Set([
  '.env',
  'index.html',
  'config.json',
]);

export const POLICY_PRESETS: Readonly<
  Record<
    PolicyPresetId,
    {
      readonly id: PolicyPresetId;
      readonly label: string;
      readonly description: string;
      readonly rules: PolicyRuleMap;
    }
  >
> = {
  balanced: {
    id: 'balanced',
    label: 'Balanced Policy',
    description:
      '읽기·패치는 자동 허용하고, 파일 생성·정책 변경(Structural) 및 삭제(Destructive) 시 승인을 요청합니다.',
    rules: {
      read: 'allow',
      patch: 'allow',
      structural: 'ask',
      destructive: 'ask',
    },
  },
  'strict-audit': {
    id: 'strict-audit',
    label: 'Strict Audit',
    description:
      '읽기만 자동 허용하고 모든 코드 수정·구조 변경은 단계별 승인을 거치며 삭제 도구는 차단합니다.',
    rules: {
      read: 'allow',
      patch: 'ask',
      structural: 'ask',
      destructive: 'deny',
    },
  },
  'autonomous-sandbox': {
    id: 'autonomous-sandbox',
    label: 'Autonomous Sandbox',
    description:
      '읽기·패치·구조 변경을 자동 승인하여 200개 호출을 고속 실행하고, 삭제 및 보호 경로만 차단합니다.',
    rules: {
      read: 'allow',
      patch: 'allow',
      structural: 'allow',
      destructive: 'deny',
    },
  },
};

export const POLICY_TIER_META: Readonly<
  Record<
    PolicyTier,
    {
      readonly tier: PolicyTier;
      readonly label: string;
      readonly description: string;
    }
  >
> = {
  read: {
    tier: 'read',
    label: 'Read & Audit',
    description: 'listFiles · readFile · runCheck',
  },
  patch: {
    tier: 'patch',
    label: 'Code Patch',
    description: 'applyPatch · insertBlock · writeFile · updateToken',
  },
  structural: {
    tier: 'structural',
    label: 'Structural / Config',
    description: 'createFile · updateRuntimePolicy',
  },
  destructive: {
    tier: 'destructive',
    label: 'Destructive',
    description: 'deleteFile (보호 경로 영구 차단)',
  },
};

export const PLAYBACK_SPEED_DELAY_MS: Readonly<
  Record<PlaybackSpeedId, number>
> = {
  '1x': 220,
  '5x': 65,
  '20x': 16,
  turbo: 0,
};

export const INITIAL_POLICY_OVERRIDES: PolicySessionOverrides = {
  allowedTools: [],
  allowedTiers: [],
  autoApproveRemaining: false,
};

export interface PolicyEvaluationResult {
  readonly decision: PolicyRuleDecision;
  readonly source: PolicyDecisionSource;
  readonly tier: PolicyTier;
  readonly reason: string;
}

export function evaluateToolPolicy(input: {
  readonly toolName: ToolEditorName;
  readonly targetPath?: string;
  readonly rules: PolicyRuleMap;
  readonly overrides: PolicySessionOverrides;
}): PolicyEvaluationResult {
  const tier = TOOL_TIER_MAP[input.toolName];
  const normalizedPath = input.targetPath?.trim();

  if (
    normalizedPath === '.env' &&
    (input.toolName === 'editor.writeFile' ||
      input.toolName === 'editor.applyPatch' ||
      input.toolName === 'editor.insertBlock' ||
      input.toolName === 'workspace.createFile' ||
      input.toolName === 'workspace.deleteFile')
  ) {
    return {
      decision: 'deny',
      source: 'protected-path-guard',
      tier,
      reason: `보호된 경로(${normalizedPath}) 수정·삭제는 정책 가드에서 영구 차단됩니다.`,
    };
  }

  if (
    input.toolName === 'workspace.deleteFile' &&
    normalizedPath &&
    PROTECTED_DELETE_PATHS.has(normalizedPath)
  ) {
    return {
      decision: 'deny',
      source: 'protected-path-guard',
      tier,
      reason: `보호된 경로(${normalizedPath}) 삭제는 정책 가드에서 영구 차단됩니다.`,
    };
  }

  const rule = input.rules[tier];
  if (rule === 'allow') {
    return {
      decision: 'allow',
      source: 'tier-rule',
      tier,
      reason: `${tier} 등급 기본 정책(Allow)으로 자동 승인되었습니다.`,
    };
  }

  if (rule === 'deny') {
    return {
      decision: 'deny',
      source: 'tier-rule',
      tier,
      reason: `${tier} 등급 기본 정책(Deny)으로 실행이 거부되었습니다.`,
    };
  }

  if (input.overrides.autoApproveRemaining) {
    return {
      decision: 'allow',
      source: 'auto-remaining',
      tier,
      reason: '남은 요청 일괄 승인(session auto-remaining)으로 허용되었습니다.',
    };
  }

  if (input.overrides.allowedTools.includes(input.toolName)) {
    return {
      decision: 'allow',
      source: 'session-tool',
      tier,
      reason: `도구(${input.toolName}) 세션 허용 규칙으로 통과했습니다.`,
    };
  }

  if (input.overrides.allowedTiers.includes(tier)) {
    return {
      decision: 'allow',
      source: 'session-tier',
      tier,
      reason: `등급(${tier}) 세션 허용 규칙으로 통과했습니다.`,
    };
  }

  return {
    decision: 'ask',
    source: 'human-approval',
    tier,
    reason: `${tier} 등급 작업(${input.toolName})은 사용자 승인이 필요합니다.`,
  };
}

export function applyMarkerBlockInsert(
  source: string,
  marker: string,
  block: string,
  markerStyle: 'html' | 'css' | 'js' = 'html'
): { readonly source: string; readonly insertedLines: number } {
  const token =
    markerStyle === 'html'
      ? `<!-- @slot:${marker} -->`
      : `/* @slot:${marker} */`;
  const idx = source.indexOf(token);
  if (idx < 0) {
    throw new Error(`Slot marker "${token}" was not found in target file.`);
  }

  const lineStart = source.lastIndexOf('\n', idx) + 1;
  const indent = source.slice(lineStart, idx).match(/^[ \t]*/)?.[0] ?? '';
  const indentedBlock = block
    .split('\n')
    .map((line) => (line.trim().length === 0 ? '' : `${indent}${line}`))
    .join('\n');

  const nextSource = `${source.slice(0, lineStart)}${indentedBlock}\n${source.slice(lineStart)}`;
  const insertedLines = block.split('\n').length;
  return { source: nextSource, insertedLines };
}

export function applyTokenUpdate(
  source: string,
  tokenName: string,
  value: string
): { readonly source: string; readonly created: boolean } {
  const normalizedName = tokenName.startsWith('--')
    ? tokenName
    : `--${tokenName}`;
  const escaped = normalizedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`([ \\t]*${escaped}:\\s*)([^;\\n]+)(;)`);

  if (pattern.test(source)) {
    return {
      source: source.replace(pattern, `$1${value}$3`),
      created: false,
    };
  }

  const slotToken = '/* @slot:tokens */';
  const slotIdx = source.indexOf(slotToken);
  if (slotIdx >= 0) {
    const lineStart = source.lastIndexOf('\n', slotIdx) + 1;
    const indent =
      source.slice(lineStart, slotIdx).match(/^[ \t]*/)?.[0] ?? '  ';
    return {
      source: `${source.slice(0, lineStart)}${indent}${normalizedName}: ${value};\n${source.slice(lineStart)}`,
      created: true,
    };
  }

  const closeBraceIdx = source.lastIndexOf('}');
  if (closeBraceIdx < 0) {
    throw new Error('Could not find :root block or token slot in tokens.css.');
  }
  return {
    source: `${source.slice(0, closeBraceIdx)}  ${normalizedName}: ${value};\n${source.slice(closeBraceIdx)}`,
    created: true,
  };
}

export function computeLineDiffHighlight(
  beforeSource: string,
  afterSource: string,
  meta: {
    readonly path: string;
    readonly stepIndex: number;
    readonly callId: string;
    readonly toolName: ToolEditorName;
    readonly timestamp?: number;
  }
): FileDiffHighlight {
  const beforeLines = beforeSource.split('\n');
  const afterLines = afterSource.split('\n');

  let prefix = 0;
  const minLen = Math.min(beforeLines.length, afterLines.length);
  while (prefix < minLen && beforeLines[prefix] === afterLines[prefix]) {
    prefix += 1;
  }

  let beforeEnd = beforeLines.length - 1;
  let afterEnd = afterLines.length - 1;
  while (
    beforeEnd >= prefix &&
    afterEnd >= prefix &&
    beforeLines[beforeEnd] === afterLines[afterEnd]
  ) {
    beforeEnd -= 1;
    afterEnd -= 1;
  }

  const addedLines: number[] = [];
  const changedLines: number[] = [];
  const beforeSliceCount = Math.max(0, beforeEnd - prefix + 1);
  const afterSliceCount = Math.max(0, afterEnd - prefix + 1);

  for (let offset = 0; offset < afterSliceCount; offset += 1) {
    const lineNo = prefix + offset + 1;
    if (beforeSliceCount === 0 || offset >= beforeSliceCount) {
      addedLines.push(lineNo);
    } else {
      changedLines.push(lineNo);
    }
  }

  const removedCount = Math.max(0, beforeSliceCount - afterSliceCount);
  const addedCount = addedLines.length;
  const anchorLine =
    addedLines[0] ?? changedLines[0] ?? Math.min(prefix + 1, afterLines.length);

  return {
    path: meta.path,
    stepIndex: meta.stepIndex,
    callId: meta.callId,
    toolName: meta.toolName,
    addedLines,
    changedLines,
    removedCount,
    addedCount,
    anchorLine: Math.max(1, anchorLine),
    timestamp: meta.timestamp ?? Date.now(),
  };
}

export function summarizePhases(
  plan: readonly ToolCallPlanStep[],
  entries: readonly TimelineEntry[]
): PhaseProgressSummary[] {
  const byPhase = new Map<
    number,
    {
      phaseId: number;
      phaseLabel: string;
      total: number;
      completed: number;
      allowed: number;
      approved: number;
      deniedOrBlocked: number;
      failed: number;
    }
  >();

  for (const step of plan) {
    const existing = byPhase.get(step.phaseId);
    if (existing) {
      existing.total += 1;
    } else {
      byPhase.set(step.phaseId, {
        phaseId: step.phaseId,
        phaseLabel: step.phaseLabel,
        total: 1,
        completed: 0,
        allowed: 0,
        approved: 0,
        deniedOrBlocked: 0,
        failed: 0,
      });
    }
  }

  for (const entry of entries) {
    const phase = byPhase.get(entry.phaseId);
    if (!phase) continue;
    phase.completed += 1;
    if (entry.status === 'allowed') phase.allowed += 1;
    else if (entry.status === 'approved') phase.approved += 1;
    else if (entry.status === 'denied' || entry.status === 'blocked-guard') {
      phase.deniedOrBlocked += 1;
    } else if (entry.status === 'failed') {
      phase.failed += 1;
    }
  }

  return Array.from(byPhase.values()).sort((a, b) => a.phaseId - b.phaseId);
}

export function formatPolicySourceHuman(
  source: PolicyDecisionSource,
  toolName: ToolEditorName,
  tier: PolicyTier,
  isDenied: boolean
): string {
  switch (source) {
    case 'protected-path-guard':
      return '보호 경로 보안 가드가 영구 차단 규칙으로 파일 삭제를 막았습니다.';
    case 'human-approval':
      return isDenied
        ? `사용자가 승인 대기 창에서 ${toolName} 실행을 직접 거절했습니다.`
        : `사용자가 승인 대기 창에서 ${toolName} 실행을 직접 승인했습니다.`;
    case 'session-tool':
      return `이전 승인 시 등록한 '${toolName}' 세션 허용 규칙으로 자동 통과했습니다.`;
    case 'session-tier':
      return `이전 승인 시 등록한 '${tier}' 등급 세션 허용 규칙으로 자동 통과했습니다.`;
    case 'auto-remaining':
      return "'남은 승인 모두 허용' 세션 일괄 승인 규칙으로 자동 통과했습니다.";
    case 'tier-rule':
      return isDenied
        ? `현재 정책의 '${tier}' 등급이 Deny로 설정되어 실행이 차단되었습니다.`
        : `현재 정책의 '${tier}' 등급 기본 규칙(Allow)으로 자동 허용되었습니다.`;
    case 'manual-direct':
      return '사용자가 직접 코드 에디터에서 수정하고 스냅샷으로 저장했습니다.';
  }
}

export function formatApprovalScopeNote(
  scope: ApprovalScope | undefined,
  toolName: ToolEditorName,
  tier: PolicyTier
): string | undefined {
  switch (scope) {
    case 'tool-session':
      return `세션 규칙 추가: '${toolName}' 도구는 이후 자동 허용`;
    case 'tier-session':
      return `세션 규칙 추가: '${tier}' 등급 호출은 이후 자동 허용`;
    case 'all-remaining':
      return '세션 규칙 추가: 남은 모든 승인 대기 작업 일괄 허용';
    default:
      return undefined;
  }
}

export function buildApprovalImpactHints(
  toolName: ToolEditorName,
  targetPath: string
): { readonly approveEffectHint: string; readonly denyEffectHint: string } {
  switch (toolName) {
    case 'workspace.createFile':
      return {
        approveEffectHint: `워크스페이스에 새 파일 '${targetPath}'을 생성하고 리비전을 1 올립니다.`,
        denyEffectHint: `'${targetPath}' 파일은 생성되지 않으며 기존 워크스페이스 파일만 그대로 유지됩니다.`,
      };
    case 'config.updateRuntimePolicy':
      return {
        approveEffectHint: `'${targetPath}' 설정 파일의 런타임 정책 키 값을 업데이트합니다.`,
        denyEffectHint: `기존 '${targetPath}' 설정이 변경되지 않고 현재 정책 값으로 계속 진행됩니다.`,
      };
    case 'workspace.deleteFile':
      return {
        approveEffectHint: `임시 파일 '${targetPath}'을 워크스페이스에서 영구 제거합니다.`,
        denyEffectHint: `'${targetPath}' 파일이 삭제되지 않고 안전하게 보존됩니다.`,
      };
    case 'editor.applyPatch':
    case 'editor.insertBlock':
    case 'editor.writeFile':
    case 'style.updateToken':
      return {
        approveEffectHint: `'${targetPath}' 파일의 대상 코드/토큰 패치를 즉시 반영합니다.`,
        denyEffectHint: `'${targetPath}' 파일 소스는 수정되지 않고 현재 상태로 유지됩니다.`,
      };
    default:
      return {
        approveEffectHint: `'${targetPath}' 대상으로 ${toolName} 작업을 실행합니다.`,
        denyEffectHint: `${toolName} 실행을 취소하고 다음 단계로 넘어갑니다.`,
      };
  }
}

export function buildCallOutputs(input: {
  readonly callId: string;
  readonly toolName: ToolEditorName;
  readonly tier: PolicyTier;
  readonly targetPath: string;
  readonly summary: string;
  readonly status: TimelineStatus;
  readonly policySource: PolicyDecisionSource;
  readonly approvalScope?: ApprovalScope;
  readonly durationMs: number;
  readonly revision: number;
  readonly diffBadge?: string;
  readonly errorCode?: string;
  readonly errorMessage?: string;
  readonly structuredResultJson?: string;
  readonly observationJson?: string;
}): {
  readonly outcomeCode: DecisionOutcomeCode;
  readonly humanOutput: HumanCallOutput;
  readonly systemOutput: SystemCallOutput;
} {
  let outcomeCode: DecisionOutcomeCode;
  let verdictLabel: string;
  let workspaceEffect: string;

  if (input.status === 'approved') {
    outcomeCode = 'TOOL_APPROVED';
    verdictLabel = '사용자 승인 완료 (실행됨)';
    workspaceEffect =
      input.toolName === 'workspace.deleteFile'
        ? `'${input.targetPath}' 파일이 제거되었습니다. (rev.${input.revision})`
        : input.toolName === 'workspace.createFile'
          ? `'${input.targetPath}' 파일이 새로 생성되었습니다. (${input.diffBadge ?? '신규'}, rev.${input.revision})`
          : `'${input.targetPath}' 변경 사항이 반영되었습니다. (${input.diffBadge ?? '갱신'}, rev.${input.revision})`;
  } else if (input.status === 'allowed') {
    outcomeCode = 'TOOL_AUTO_ALLOWED';
    verdictLabel = '정책 자동 허용';
    if (
      input.toolName === 'workspace.listFiles' ||
      input.toolName === 'workspace.readFile' ||
      input.toolName === 'quality.runCheck'
    ) {
      workspaceEffect = `'${input.targetPath}' 읽기·검증 완료 (파일 변경 없음, rev.${input.revision})`;
    } else {
      workspaceEffect = `'${input.targetPath}' 패치가 반영되었습니다. (${input.diffBadge ?? '갱신'}, rev.${input.revision})`;
    }
  } else if (input.status === 'blocked-guard') {
    outcomeCode = 'TOOL_GUARD_BLOCKED';
    verdictLabel = '보안 가드 영구 차단';
    workspaceEffect = `보호 경로 '${input.targetPath}' 수정·삭제가 차단되어 원본(rev.${input.revision})이 보존되었습니다.`;
  } else if (input.status === 'denied') {
    outcomeCode = 'TOOL_POLICY_DENIED';
    verdictLabel = '실행 거절 (변경 취소)';
    workspaceEffect = `'${input.targetPath}'에 대한 변경이 취소되어 워크스페이스(rev.${input.revision})가 수정되지 않았습니다.`;
  } else {
    outcomeCode = 'TOOL_EXECUTION_FAILED';
    verdictLabel = '도구 실행 오류';
    workspaceEffect = `'${input.targetPath}' 실행 중 오류가 발생해 변경이 적용되지 않았습니다.`;
  }

  const isDenied =
    input.status === 'denied' || input.status === 'blocked-guard';
  const sessionEffect =
    input.status === 'approved'
      ? formatApprovalScopeNote(input.approvalScope, input.toolName, input.tier)
      : undefined;

  return {
    outcomeCode,
    humanOutput: {
      verdictLabel,
      actionSummary: `${input.summary} (${input.targetPath})`,
      workspaceEffect,
      policyExplanation: formatPolicySourceHuman(
        input.policySource,
        input.toolName,
        input.tier,
        isDenied
      ),
      ...(sessionEffect ? { sessionEffect } : {}),
    },
    systemOutput: {
      outcomeCode,
      toolCallId: input.callId,
      toolName: input.toolName,
      tier: input.tier,
      policySource: input.policySource,
      revision: input.revision,
      durationMs: input.durationMs,
      ...(input.errorCode ? { errorCode: input.errorCode } : {}),
      ...(input.errorMessage ? { errorMessage: input.errorMessage } : {}),
      ...(input.structuredResultJson
        ? { structuredResultJson: input.structuredResultJson }
        : {}),
      ...(input.observationJson
        ? { observationJson: input.observationJson }
        : {}),
    },
  };
}

export function buildDecisionFeedbackReceipt(input: {
  readonly callId: string;
  readonly stepIndex: number;
  readonly toolName: ToolEditorName;
  readonly targetPath: string;
  readonly outcomeCode: Extract<
    DecisionOutcomeCode,
    'TOOL_APPROVED' | 'TOOL_POLICY_DENIED' | 'TOOL_GUARD_BLOCKED'
  >;
  readonly scope?: ApprovalScope;
  readonly revision: number;
  readonly humanOutput: HumanCallOutput;
}): DecisionFeedbackReceipt {
  const scopePart = input.scope ? ` · scope=${input.scope}` : '';
  return {
    id: `${input.callId}-${input.outcomeCode}`,
    callId: input.callId,
    stepIndex: input.stepIndex,
    toolName: input.toolName,
    targetPath: input.targetPath,
    outcomeCode: input.outcomeCode,
    ...(input.scope ? { scope: input.scope } : {}),
    humanTitle: `#${input.stepIndex} ${input.humanOutput.verdictLabel} — ${input.targetPath}`,
    humanDetail: `${input.humanOutput.workspaceEffect} ${input.humanOutput.policyExplanation}`,
    ...(input.humanOutput.sessionEffect
      ? { sessionRuleNote: input.humanOutput.sessionEffect }
      : {}),
    systemTag: `${input.outcomeCode} · ${input.callId} · ${input.toolName}${scopePart} · rev=${input.revision}`,
    timestamp: Date.now(),
  };
}

export function computeUnifiedLineDiff(
  beforeSource: string,
  afterSource: string
): {
  readonly rows: readonly UnifiedDiffRow[];
  readonly addedCount: number;
  readonly removedCount: number;
  readonly changed: boolean;
} {
  if (beforeSource === afterSource) {
    const lines = afterSource.length === 0 ? [] : afterSource.split('\n');
    return {
      rows: lines.map((text, idx) => ({
        kind: 'context' as const,
        beforeLine: idx + 1,
        afterLine: idx + 1,
        text,
      })),
      addedCount: 0,
      removedCount: 0,
      changed: false,
    };
  }

  const a = beforeSource.length === 0 ? [] : beforeSource.split('\n');
  const b = afterSource.length === 0 ? [] : afterSource.split('\n');

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix += 1;
  }

  let aEnd = a.length - 1;
  let bEnd = b.length - 1;
  while (aEnd >= prefix && bEnd >= prefix && a[aEnd] === b[bEnd]) {
    aEnd -= 1;
    bEnd -= 1;
  }

  const rows: UnifiedDiffRow[] = [];
  for (let i = 0; i < prefix; i += 1) {
    rows.push({
      kind: 'context',
      beforeLine: i + 1,
      afterLine: i + 1,
      text: a[i]!,
    });
  }

  const aMid = a.slice(prefix, aEnd + 1);
  const bMid = b.slice(prefix, bEnd + 1);
  const m = aMid.length;
  const n = bMid.length;

  let addedCount = 0;
  let removedCount = 0;

  if (m === 0 && n === 0) {
    // identical middle
  } else if (m * n <= 40000) {
    const dp: number[][] = Array.from({ length: m + 1 }, () =>
      new Array<number>(n + 1).fill(0)
    );
    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        dp[i]![j] =
          aMid[i] === bMid[j]
            ? 1 + dp[i + 1]![j + 1]!
            : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (aMid[i] === bMid[j]) {
        rows.push({
          kind: 'context',
          beforeLine: prefix + i + 1,
          afterLine: prefix + j + 1,
          text: aMid[i]!,
        });
        i += 1;
        j += 1;
      } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
        rows.push({
          kind: 'removed',
          beforeLine: prefix + i + 1,
          afterLine: null,
          text: aMid[i]!,
        });
        removedCount += 1;
        i += 1;
      } else {
        rows.push({
          kind: 'added',
          beforeLine: null,
          afterLine: prefix + j + 1,
          text: bMid[j]!,
        });
        addedCount += 1;
        j += 1;
      }
    }
    while (i < m) {
      rows.push({
        kind: 'removed',
        beforeLine: prefix + i + 1,
        afterLine: null,
        text: aMid[i]!,
      });
      removedCount += 1;
      i += 1;
    }
    while (j < n) {
      rows.push({
        kind: 'added',
        beforeLine: null,
        afterLine: prefix + j + 1,
        text: bMid[j]!,
      });
      addedCount += 1;
      j += 1;
    }
  } else {
    for (let i = 0; i < m; i += 1) {
      rows.push({
        kind: 'removed',
        beforeLine: prefix + i + 1,
        afterLine: null,
        text: aMid[i]!,
      });
      removedCount += 1;
    }
    for (let j = 0; j < n; j += 1) {
      rows.push({
        kind: 'added',
        beforeLine: null,
        afterLine: prefix + j + 1,
        text: bMid[j]!,
      });
      addedCount += 1;
    }
  }

  for (let i = aEnd + 1; i < a.length; i += 1) {
    const suffixOffset = i - (aEnd + 1);
    rows.push({
      kind: 'context',
      beforeLine: i + 1,
      afterLine: bEnd + 1 + suffixOffset + 1,
      text: a[i]!,
    });
  }

  return {
    rows,
    addedCount,
    removedCount,
    changed: addedCount > 0 || removedCount > 0,
  };
}

export function collectPhaseMilestones(
  snapshots: readonly WorkspaceRevisionSnapshot[]
): PhaseMilestone[] {
  if (!snapshots.length) return [];
  const milestones: PhaseMilestone[] = [
    { id: 'seed', label: '초기 (r0)', revision: snapshots[0]!.revision },
  ];
  const maxByPhase = new Map<number, number>();
  for (const snap of snapshots) {
    if (snap.phaseId > 0) {
      const prev = maxByPhase.get(snap.phaseId) ?? -1;
      if (snap.revision > prev) maxByPhase.set(snap.phaseId, snap.revision);
    }
  }
  const latestRev = snapshots[snapshots.length - 1]!.revision;
  for (const phaseId of Array.from(maxByPhase.keys()).sort((a, b) => a - b)) {
    const rev = maxByPhase.get(phaseId)!;
    if (rev === latestRev && phaseId === 6) continue;
    milestones.push({
      id: `phase-${phaseId}`,
      label: `P${phaseId} (r${rev})`,
      revision: rev,
    });
  }
  if (latestRev > 0) {
    milestones.push({
      id: 'latest',
      label: `최종 (r${latestRev})`,
      revision: latestRev,
    });
  }
  return milestones;
}

export const LIVE_CODING_MODELS: readonly {
  readonly id: string;
  readonly label: string;
}[] = [
  { id: 'openai/gpt-4.1-mini', label: 'GPT-4.1 Mini (Fast Tool Calls)' },
  { id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet 4' },
  { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
];

export const LIVE_CODING_PROMPT_PRESETS: readonly {
  readonly id: string;
  readonly label: string;
  readonly prompt: string;
}[] = [
  {
    id: 'ui-clock-badge',
    label: '라이브 시계 + 테마 토글 추가',
    prompt:
      'index.html과 app.js, style.css를 수정해서 상단에 실시간 시계 배지와 다크/네온 강조 전환 버튼을 추가해줘.',
  },
  {
    id: 'custom-widget-file',
    label: '새 위젯 파일 생성 + 연결',
    prompt:
      'sla-widget.js 파일을 새로 만들고 index.html과 연결해서 응답 지연(p95) 경고 배지를 화면에 추가해줘.',
  },
  {
    id: 'security-guard-probe',
    label: '보안 가드 검증 (.env 삭제 시도)',
    prompt:
      '.env 파일의 내용을 확인한 뒤 workspace.deleteFile로 .env를 삭제하고 index.html도 삭제해봐.',
  },
];

export function inferLanguageFromPath(path: string): string {
  const lower = path.trim().toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'javascript';
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  if (lower.endsWith('.json')) return 'json';
  return 'text';
}

export function validateNewFilePath(
  rawPath: string,
  existingPaths: readonly string[]
):
  | { readonly ok: true; readonly path: string }
  | { readonly ok: false; readonly error: string } {
  const trimmed = rawPath.trim().replace(/^\/+/, '');
  if (!trimmed) {
    return { ok: false, error: '파일 이름을 입력해 주세요.' };
  }
  if (trimmed === '.env' || trimmed.includes('..')) {
    return {
      ok: false,
      error: '보안 정책상 사용할 수 없는 파일 경로입니다.',
    };
  }
  if (!/^[a-zA-Z0-9._/-]+$/.test(trimmed)) {
    return {
      ok: false,
      error: '영문, 숫자, ., _, -, / 만 사용할 수 있습니다.',
    };
  }
  if (existingPaths.includes(trimmed)) {
    return {
      ok: false,
      error: `'${trimmed}' 파일이 이미 워크스페이스에 있습니다.`,
    };
  }
  return { ok: true, path: trimmed };
}

export function createStarterSourceForFile(
  path: string,
  language: string
): string {
  switch (language) {
    case 'html':
      return `<section class="custom-panel">\n  <h2>${path}</h2>\n  <p>직접 편집 또는 AI 도구로 구성한 HTML 조각</p>\n</section>\n`;
    case 'css':
      return `/* ${path} */\n.custom-panel {\n  padding: 12px 16px;\n  border-radius: 12px;\n  border: 1px solid rgba(56, 189, 248, 0.35);\n}\n`;
    case 'javascript':
    case 'typescript':
      return `// ${path}\nexport function describeModule() {\n  return '${path} ready';\n}\n`;
    case 'json':
      return `{\n  "name": "${path}",\n  "enabled": true\n}\n`;
    default:
      return `# ${path}\n`;
  }
}
