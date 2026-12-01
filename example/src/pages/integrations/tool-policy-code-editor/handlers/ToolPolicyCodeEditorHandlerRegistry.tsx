import { collectPreviewDiagnostics } from '@context-action/live-code-editor';
import {
  clearStoredOpenRouterApiKey,
  getStoredOpenRouterApiKey,
  saveOpenRouterApiKey,
  subscribeStoredOpenRouterApiKey,
} from '@context-action/openrouter-browser-storage';
import {
  type ModelToolCall,
  TOOL_CALL_ERROR_CODES,
  type ToolApprovalRequestInput,
  type ToolApprovalSnapshot,
  type ToolCallResult,
} from '@context-action/tool-protocol';
import { type ReactNode, useCallback, useEffect, useMemo, useRef } from 'react';
import { applyLiveEditorTextPatch } from '../../../../lib/live-editor-text-patch';
import { createToolCallPlan200 } from '../business/tool-call-plan-200';
import {
  applyMarkerBlockInsert,
  applyTokenUpdate,
  buildApprovalImpactHints,
  buildCallOutputs,
  buildDecisionFeedbackReceipt,
  computeLineDiffHighlight,
  createStarterSourceForFile,
  evaluateToolPolicy,
  inferLanguageFromPath,
  PLAYBACK_SPEED_DELAY_MS,
  POLICY_PRESETS,
  PROTECTED_DELETE_PATHS,
  TOOL_TIER_MAP,
  validateNewFilePath,
} from '../business/tool-policy-editor-rules';
import type {
  ApprovalScope,
  EditorWorkspaceFile,
  LiveCodingTurn,
  PendingApprovalView,
  PolicyTier,
  TimelineEntry,
  ToolCallPlanStep,
  ToolEditorName,
  WorkspaceRevisionSnapshot,
} from '../business/tool-policy-editor-types';
import {
  useRuntimeControllerInstance,
  useToolPolicyBusinessCommandHandler,
  useToolPolicyBusinessGuard,
  useToolPolicyBusinessObserver,
  useToolPolicyEditorStore,
  useToolPolicyLayoutCommandHandler,
} from '../contexts/ToolPolicyCodeEditorContexts';
import {
  type LiveCodingTurnRunner,
  runOpenRouterLiveCodingTurn,
} from '../runtime/toolPolicyEditorPipeline';

function waitMs(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  if (ms <= 0) {
    return new Promise((resolve) => {
      const id = globalThis.setTimeout(() => resolve(!signal.aborted), 0);
      signal.addEventListener(
        'abort',
        () => {
          globalThis.clearTimeout(id);
          resolve(false);
        },
        { once: true }
      );
    });
  }
  return new Promise((resolve) => {
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      resolve(false);
    };
    const timer = globalThis.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(!signal.aborted);
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function summarizeResultDiffBadge(result: ToolCallResult): string | undefined {
  if (result.isError) return undefined;
  const structured = result.structuredContent as
    | { addedCount?: number; removedCount?: number; changedCount?: number }
    | undefined;
  if (!structured) return undefined;
  const added = structured.addedCount ?? 0;
  const removed = structured.removedCount ?? 0;
  const changed = structured.changedCount ?? 0;
  if (added === 0 && removed === 0 && changed === 0) return undefined;
  const parts: string[] = [];
  if (added > 0) parts.push(`+${added}`);
  if (changed > 0) parts.push(`~${changed}`);
  if (removed > 0) parts.push(`-${removed}`);
  return parts.join(' ');
}

function maskOpenRouterKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (!trimmed) return '';
  if (trimmed.length >= 10) {
    return `${trimmed.slice(0, 6)}•••${trimmed.slice(-4)}`;
  }
  return '••••••••';
}

function buildLiveWorkspaceSummary(
  files: readonly EditorWorkspaceFile[]
): string {
  return files
    .map((file) => {
      const flag = file.secret
        ? ' [SECRET - DO NOT EDIT OR DELETE]'
        : file.protected
          ? ' [DELETE-PROTECTED]'
          : '';
      const body = file.secret ? '[REDACTED]' : file.source;
      return `=== ${file.path} (${file.language})${flag} ===\n${body}`;
    })
    .join('\n\n');
}

interface ActiveCallMeta {
  readonly callId: string;
  readonly stepIndex: number;
  readonly phaseId: number;
  readonly phaseLabel: string;
  readonly targetPath: string;
  readonly summary: string;
  readonly rationale?: string;
}

export function ToolPolicyCodeEditorHandlerRegistry({
  children,
  liveCodingRunner = runOpenRouterLiveCodingTurn,
}: {
  children: ReactNode;
  liveCodingRunner?: LiveCodingTurnRunner;
}) {
  const planSteps = useMemo(() => createToolCallPlan200(), []);
  const stepByCallId = useMemo(
    () =>
      new Map<string, ToolCallPlanStep>(planSteps.map((s) => [s.callId, s])),
    [planSteps]
  );

  const controller = useRuntimeControllerInstance();

  const workspaceStore = useToolPolicyEditorStore('workspace');
  const playbackStore = useToolPolicyEditorStore('playback');
  const policyStore = useToolPolicyEditorStore('policy');
  const timelineStore = useToolPolicyEditorStore('timeline');
  const approvalStore = useToolPolicyEditorStore('approval');
  const uiStore = useToolPolicyEditorStore('ui');
  const compareStore = useToolPolicyEditorStore('compare');
  const agentStore = useToolPolicyEditorStore('agent');

  const abortControllerRef = useRef<AbortController | null>(null);
  const agentAbortRef = useRef<AbortController | null>(null);
  const loopRunIdRef = useRef(0);
  const pauseRequestedRef = useRef(false);
  const approvalScopeByCallIdRef = useRef(new Map<string, ApprovalScope>());
  const liveCallMetaByIdRef = useRef(new Map<string, ActiveCallMeta>());
  const activeCallMetaRef = useRef<ActiveCallMeta | null>(null);
  const liveCallSeqRef = useRef(0);
  const compareReplayTimerRef = useRef<ReturnType<
    typeof globalThis.setInterval
  > | null>(null);

  const stopCompareTimer = useCallback(() => {
    if (compareReplayTimerRef.current !== null) {
      globalThis.clearInterval(compareReplayTimerRef.current);
      compareReplayTimerRef.current = null;
    }
  }, []);

  // Sync browser-local OpenRouter key status
  useEffect(() => {
    const syncKeyState = () => {
      const stored = getStoredOpenRouterApiKey();
      const prev = agentStore.getValue();
      const hasApiKey = stored.length > 0;
      const maskedApiKey = maskOpenRouterKey(stored);
      if (prev.hasApiKey !== hasApiKey || prev.maskedApiKey !== maskedApiKey) {
        agentStore.setValue({
          ...prev,
          hasApiKey,
          maskedApiKey,
        });
      }
    };
    syncKeyState();
    return subscribeStoredOpenRouterApiKey(syncKeyState);
  }, [agentStore]);

  // Sync external ToolApprovalQueue store into Context-Action ApprovalStore
  useEffect(() => {
    const enrichApprovalSnapshot = (
      snapshot: ToolApprovalSnapshot
    ): PendingApprovalView => {
      const callId = String(snapshot.toolCallId ?? '');
      const step = stepByCallId.get(callId);
      const liveMeta = liveCallMetaByIdRef.current.get(callId);
      const toolName = snapshot.name as ToolEditorName;
      const targetPath =
        step?.targetPath ?? liveMeta?.targetPath ?? '(workspace)';
      const hints = buildApprovalImpactHints(toolName, targetPath);
      return {
        id: snapshot.id,
        toolCallId: callId,
        stepIndex: step?.index ?? liveMeta?.stepIndex ?? 0,
        phaseLabel: step?.phaseLabel ?? liveMeta?.phaseLabel ?? '실제 AI 코딩',
        name: toolName,
        tier: step?.tier ?? TOOL_TIER_MAP[toolName] ?? 'structural',
        targetPath,
        summary:
          step?.summary ??
          liveMeta?.summary ??
          `AI 요청: ${toolName} (${targetPath})`,
        rationale:
          step?.rationale ??
          liveMeta?.rationale ??
          '실제 AI 코딩 에이전트가 요청한 작업으로 정책 규칙에 따라 사용자 승인이 필요합니다.',
        approveEffectHint: hints.approveEffectHint,
        denyEffectHint: hints.denyEffectHint,
        argumentKeys: snapshot.argumentKeys,
        safeArgumentPreview: snapshot.safeArgumentPreview,
        source: snapshot.source,
        mode: snapshot.mode ?? 'agent',
        createdAt: snapshot.createdAt,
      };
    };

    const syncPendingApprovals = () => {
      const pending = controller.runtime.approvalQueue.store
        .getSnapshot()
        .map(enrichApprovalSnapshot);
      const prev = approvalStore.getValue();
      approvalStore.setValue({
        ...prev,
        pending,
      });
    };

    const unsubscribe =
      controller.runtime.approvalQueue.store.subscribe(syncPendingApprovals);
    syncPendingApprovals();

    return () => {
      unsubscribe();
      stopCompareTimer();
      abortControllerRef.current?.abort();
      agentAbortRef.current?.abort();
      controller.runtime.approvalQueue.denyAll();
    };
  }, [approvalStore, controller, stepByCallId, stopCompareTimer]);

  const createPolicyEvaluator = useCallback(
    (sourceKind: 'simulation' | 'live-agent') =>
      async (input: ToolApprovalRequestInput): Promise<'allow' | 'deny'> => {
        const callId = String(input.request.id ?? '');
        const step = stepByCallId.get(callId);
        const liveMeta = liveCallMetaByIdRef.current.get(callId);
        const toolName = input.request.params.name as ToolEditorName;
        const argPath =
          typeof input.request.params.arguments?.path === 'string'
            ? input.request.params.arguments.path
            : (step?.targetPath ?? liveMeta?.targetPath);
        const policyState = policyStore.getValue();

        const evaluation = evaluateToolPolicy({
          toolName,
          targetPath: argPath,
          rules: policyState.rules,
          overrides: policyState.overrides,
        });

        if (evaluation.decision === 'allow') {
          controller.policyDecisionByCallId.set(callId, {
            source: evaluation.source,
            reason: evaluation.reason,
            wasHumanDecision: false,
          });
          return 'allow';
        }

        if (evaluation.decision === 'deny') {
          controller.policyDecisionByCallId.set(callId, {
            source: evaluation.source,
            reason: evaluation.reason,
            wasHumanDecision: false,
          });
          if (evaluation.source === 'protected-path-guard') {
            policyStore.setValue({
              ...policyStore.getValue(),
              lastGuardBanner: evaluation.reason,
            });
          }
          return 'deny';
        }

        // 'ask' -> suspend execution until ToolApprovalQueue resolves
        if (sourceKind === 'simulation') {
          const prevPlayback = playbackStore.getValue();
          playbackStore.setValue({
            ...prevPlayback,
            status: 'awaiting-approval',
            activeCallId: callId,
          });
        } else {
          const prevAgent = agentStore.getValue();
          agentStore.setValue({
            ...prevAgent,
            status: 'awaiting-approval',
          });
        }

        const decision = await controller.runtime.approvalQueue.request(input);
        const chosenScope = approvalScopeByCallIdRef.current.get(callId);
        controller.policyDecisionByCallId.set(callId, {
          source: 'human-approval',
          reason:
            decision === 'allow'
              ? '사용자가 승인 게이트에서 실행을 허용했습니다.'
              : '사용자가 승인 게이트에서 실행을 거절했습니다.',
          wasHumanDecision: true,
          ...(chosenScope ? { scope: chosenScope } : {}),
        });
        return decision;
      },
    [agentStore, controller, playbackStore, policyStore, stepByCallId]
  );

  const evaluatePolicy = useMemo(
    () => createPolicyEvaluator('simulation'),
    [createPolicyEvaluator]
  );
  const evaluateLiveAgentPolicy = useMemo(
    () => createPolicyEvaluator('live-agent'),
    [createPolicyEvaluator]
  );

  // Register all schema-typed tool handlers onto ActionRegister
  useEffect(() => {
    const commitWorkspaceUpdate = (
      nextFiles: EditorWorkspaceFile[],
      changedPath: string,
      toolName: ToolEditorName,
      beforeSource: string,
      afterSource: string
    ) => {
      const currentPlayback = playbackStore.getValue();
      const meta = activeCallMetaRef.current;
      const callId = meta?.callId ?? currentPlayback.activeCallId ?? 'call-000';
      const step = stepByCallId.get(callId);
      const liveMeta = liveCallMetaByIdRef.current.get(callId);
      const resolvedStepIndex =
        step?.index ??
        liveMeta?.stepIndex ??
        meta?.stepIndex ??
        currentPlayback.currentIndex + 1;
      const resolvedPhaseId = step?.phaseId ?? liveMeta?.phaseId ?? 0;
      const resolvedPhaseLabel =
        step?.phaseLabel ??
        liveMeta?.phaseLabel ??
        meta?.phaseLabel ??
        'Tool Mutation';
      const resolvedSummary =
        step?.summary ??
        liveMeta?.summary ??
        meta?.summary ??
        `${toolName} -> ${changedPath}`;

      const prevWs = workspaceStore.getValue();
      const nextRevision = prevWs.revision + 1;
      const diagnostics = collectPreviewDiagnostics(
        nextFiles.map((file) => ({ ...file }))
      );
      const diff = computeLineDiffHighlight(beforeSource, afterSource, {
        path: changedPath,
        stepIndex: resolvedStepIndex,
        callId,
        toolName,
      });
      controller.lastDiffByCallId.set(callId, diff);

      const snapshot: WorkspaceRevisionSnapshot = {
        revision: nextRevision,
        stepIndex: resolvedStepIndex,
        callId,
        phaseId: resolvedPhaseId,
        phaseLabel: resolvedPhaseLabel,
        toolName,
        targetPath: changedPath,
        summary: resolvedSummary,
        files: nextFiles.map((file) => ({ ...file })),
      };

      workspaceStore.setValue({
        files: nextFiles,
        revision: nextRevision,
        activeDiff: diff,
        diagnostics,
        snapshots: [...prevWs.snapshots, snapshot],
      });

      const ui = uiStore.getValue();
      if (ui.followActiveFile && ui.selectedPath !== changedPath) {
        uiStore.setValue({
          ...ui,
          selectedPath: changedPath,
        });
      }

      return {
        revision: nextRevision,
        diff,
        diagnosticCount: diagnostics.length,
      };
    };

    const unregisters = [
      controller.runtime.registerHandler('workspace.listFiles', (payload) => {
        const ws = workspaceStore.getValue();
        const files = payload.includeProtected
          ? ws.files
          : ws.files.filter((file) => !file.protected);
        return {
          revision: ws.revision,
          fileCount: files.length,
          files: files.map((file) => ({
            path: file.path,
            language: file.language,
            lines: file.source.split('\n').length,
            protected: Boolean(file.protected),
          })),
        };
      }),

      controller.runtime.registerHandler('workspace.readFile', (payload) => {
        const ws = workspaceStore.getValue();
        const target = ws.files.find((file) => file.path === payload.path);
        if (!target) {
          throw new Error(`File "${payload.path}" was not found in workspace.`);
        }
        const ui = uiStore.getValue();
        if (ui.followActiveFile && ui.selectedPath !== target.path) {
          uiStore.setValue({
            ...ui,
            selectedPath: target.path,
          });
        }
        return {
          path: target.path,
          language: target.language,
          revision: ws.revision,
          lineCount: target.source.split('\n').length,
          source: target.secret ? '[REDACTED_PROTECTED_SOURCE]' : target.source,
        };
      }),

      controller.runtime.registerHandler('quality.runCheck', (payload) => {
        const ws = workspaceStore.getValue();
        const diagnostics = collectPreviewDiagnostics(
          ws.files.map((file) => ({ ...file }))
        );
        workspaceStore.setValue({
          ...ws,
          diagnostics,
        });
        return {
          scope: payload.scope,
          revision: ws.revision,
          diagnosticCount: diagnostics.length,
          diagnostics,
        };
      }),

      controller.runtime.registerHandler('editor.applyPatch', (payload) => {
        const ws = workspaceStore.getValue();
        const idx = ws.files.findIndex((file) => file.path === payload.path);
        if (idx < 0) {
          throw new Error(`Cannot patch missing file "${payload.path}".`);
        }
        const target = ws.files[idx]!;
        const patched = applyLiveEditorTextPatch(
          target.source,
          payload.search,
          payload.replace,
          payload.occurrence ?? 'first'
        );
        const nextFiles = ws.files.slice();
        const callId =
          activeCallMetaRef.current?.callId ??
          playbackStore.getValue().activeCallId ??
          undefined;
        nextFiles[idx] = {
          ...target,
          source: patched.source,
          lastCallId: callId,
        };
        const meta = commitWorkspaceUpdate(
          nextFiles,
          payload.path,
          'editor.applyPatch',
          target.source,
          patched.source
        );
        return {
          path: payload.path,
          revision: meta.revision,
          replacements: patched.replacements,
          addedCount: meta.diff.addedLines.length,
          changedCount: meta.diff.changedLines.length,
          removedCount: meta.diff.removedCount,
        };
      }),

      controller.runtime.registerHandler('editor.insertBlock', (payload) => {
        const ws = workspaceStore.getValue();
        const idx = ws.files.findIndex((file) => file.path === payload.path);
        if (idx < 0) {
          throw new Error(
            `Cannot insert block into missing file "${payload.path}".`
          );
        }
        const target = ws.files[idx]!;
        const inserted = applyMarkerBlockInsert(
          target.source,
          payload.marker,
          payload.block,
          payload.markerStyle ?? 'html'
        );
        const nextFiles = ws.files.slice();
        const callId =
          activeCallMetaRef.current?.callId ??
          playbackStore.getValue().activeCallId ??
          undefined;
        nextFiles[idx] = {
          ...target,
          source: inserted.source,
          lastCallId: callId,
        };
        const meta = commitWorkspaceUpdate(
          nextFiles,
          payload.path,
          'editor.insertBlock',
          target.source,
          inserted.source
        );
        return {
          path: payload.path,
          marker: payload.marker,
          revision: meta.revision,
          addedCount: meta.diff.addedLines.length,
          changedCount: meta.diff.changedLines.length,
          removedCount: meta.diff.removedCount,
        };
      }),

      controller.runtime.registerHandler('editor.writeFile', (payload) => {
        const ws = workspaceStore.getValue();
        const idx = ws.files.findIndex((file) => file.path === payload.path);
        if (idx < 0) {
          throw new Error(`Cannot write missing file "${payload.path}".`);
        }
        const target = ws.files[idx]!;
        if (target.secret) {
          throw new Error(`Secret file "${payload.path}" cannot be modified.`);
        }
        const callId =
          activeCallMetaRef.current?.callId ??
          playbackStore.getValue().activeCallId ??
          undefined;
        const nextFiles = ws.files.slice();
        nextFiles[idx] = {
          ...target,
          source: payload.source,
          lastCallId: callId,
        };
        const meta = commitWorkspaceUpdate(
          nextFiles,
          payload.path,
          'editor.writeFile',
          target.source,
          payload.source
        );
        return {
          path: payload.path,
          revision: meta.revision,
          addedCount: meta.diff.addedLines.length,
          changedCount: meta.diff.changedLines.length,
          removedCount: meta.diff.removedCount,
        };
      }),

      controller.runtime.registerHandler('style.updateToken', (payload) => {
        const ws = workspaceStore.getValue();
        const idx = ws.files.findIndex((file) => file.path === payload.path);
        if (idx < 0) {
          throw new Error(`Token file "${payload.path}" was not found.`);
        }
        const target = ws.files[idx]!;
        const updated = applyTokenUpdate(
          target.source,
          payload.token,
          payload.value
        );
        const nextFiles = ws.files.slice();
        const callId =
          activeCallMetaRef.current?.callId ??
          playbackStore.getValue().activeCallId ??
          undefined;
        nextFiles[idx] = {
          ...target,
          source: updated.source,
          lastCallId: callId,
        };
        const meta = commitWorkspaceUpdate(
          nextFiles,
          payload.path,
          'style.updateToken',
          target.source,
          updated.source
        );
        return {
          path: payload.path,
          token: payload.token,
          created: updated.created,
          revision: meta.revision,
          addedCount: meta.diff.addedLines.length,
          changedCount: meta.diff.changedLines.length,
          removedCount: meta.diff.removedCount,
        };
      }),

      controller.runtime.registerHandler('workspace.createFile', (payload) => {
        const ws = workspaceStore.getValue();
        const existingIdx = ws.files.findIndex(
          (file) => file.path === payload.path
        );
        const callId =
          activeCallMetaRef.current?.callId ??
          playbackStore.getValue().activeCallId ??
          undefined;
        const beforeSource =
          existingIdx >= 0 ? ws.files[existingIdx]!.source : '';
        const newFile: EditorWorkspaceFile = {
          path: payload.path,
          language: payload.language,
          source: payload.source,
          kind: 'text',
          origin: 'created',
          lastCallId: callId,
        };
        const nextFiles =
          existingIdx >= 0
            ? ws.files.map((file, i) => (i === existingIdx ? newFile : file))
            : [...ws.files, newFile];
        const meta = commitWorkspaceUpdate(
          nextFiles,
          payload.path,
          'workspace.createFile',
          beforeSource,
          payload.source
        );
        return {
          path: payload.path,
          created: existingIdx < 0,
          revision: meta.revision,
          addedCount: meta.diff.addedLines.length,
          changedCount: meta.diff.changedLines.length,
          removedCount: 0,
        };
      }),

      controller.runtime.registerHandler(
        'config.updateRuntimePolicy',
        (payload) => {
          const ws = workspaceStore.getValue();
          const idx = ws.files.findIndex((file) => file.path === payload.path);
          const callId =
            activeCallMetaRef.current?.callId ??
            playbackStore.getValue().activeCallId ??
            undefined;
          const existing = idx >= 0 ? ws.files[idx] : undefined;
          const beforeSource = existing?.source ?? '{}\n';
          let parsed: Record<string, unknown> = {};
          try {
            parsed = JSON.parse(beforeSource) as Record<string, unknown>;
          } catch {
            parsed = {};
          }
          parsed[payload.key] = payload.value;
          const nextSource = JSON.stringify(parsed, null, 2);
          const updatedFile: EditorWorkspaceFile = {
            path: payload.path,
            language: 'json',
            kind: 'text',
            source: nextSource,
            origin: existing?.origin ?? 'created',
            lastCallId: callId,
          };
          const nextFiles =
            idx >= 0
              ? ws.files.map((file, i) => (i === idx ? updatedFile : file))
              : [...ws.files, updatedFile];
          const meta = commitWorkspaceUpdate(
            nextFiles,
            payload.path,
            'config.updateRuntimePolicy',
            beforeSource,
            nextSource
          );
          return {
            path: payload.path,
            key: payload.key,
            revision: meta.revision,
            addedCount: meta.diff.addedLines.length,
            changedCount: meta.diff.changedLines.length,
            removedCount: meta.diff.removedCount,
          };
        }
      ),

      controller.runtime.registerHandler('workspace.deleteFile', (payload) => {
        const ws = workspaceStore.getValue();
        const idx = ws.files.findIndex((file) => file.path === payload.path);
        if (idx < 0) {
          return {
            path: payload.path,
            deleted: false,
            revision: ws.revision,
          };
        }
        const target = ws.files[idx]!;
        const nextFiles = ws.files.filter((file) => file.path !== payload.path);
        const meta = commitWorkspaceUpdate(
          nextFiles,
          payload.path,
          'workspace.deleteFile',
          target.source,
          ''
        );
        const ui = uiStore.getValue();
        if (ui.selectedPath === payload.path) {
          uiStore.setValue({
            ...ui,
            selectedPath: nextFiles[0]?.path ?? 'index.html',
          });
        }
        return {
          path: payload.path,
          deleted: true,
          revision: meta.revision,
          removedCount: target.source.split('\n').length,
        };
      }),
    ];

    return () => {
      for (const unregister of unregisters) unregister();
    };
  }, [controller, playbackStore, stepByCallId, uiStore, workspaceStore]);

  const recordToolCallOutcome = useCallback(
    (input: {
      readonly index: number;
      readonly callId: string;
      readonly phaseId: number;
      readonly phaseLabel: string;
      readonly toolName: ToolEditorName;
      readonly tier: PolicyTier;
      readonly targetPath: string;
      readonly summary: string;
      readonly result: ToolCallResult;
      readonly beforeRevision: number;
      readonly durationMs: number;
    }) => {
      const policyRecord = controller.policyDecisionByCallId.get(input.callId);
      const policySource = policyRecord?.source ?? 'tier-rule';
      const revision = workspaceStore.getValue().revision;
      const observationJson = controller.runtime.getLatestObservationJson(
        input.callId
      );
      const diffBadge = summarizeResultDiffBadge(input.result);

      let entryStatus: TimelineEntry['status'];
      if (!input.result.isError) {
        entryStatus = policyRecord?.wasHumanDecision ? 'approved' : 'allowed';
      } else if (
        input.result.error?.code === TOOL_CALL_ERROR_CODES.POLICY_DENIED
      ) {
        entryStatus =
          policySource === 'protected-path-guard' ? 'blocked-guard' : 'denied';
      } else {
        entryStatus = 'failed';
      }

      const structuredResultJson =
        !input.result.isError && input.result.structuredContent !== undefined
          ? JSON.stringify(input.result.structuredContent, null, 2)
          : undefined;

      const { outcomeCode, humanOutput, systemOutput } = buildCallOutputs({
        callId: input.callId,
        toolName: input.toolName,
        tier: input.tier,
        targetPath: input.targetPath,
        summary: input.summary,
        status: entryStatus,
        policySource,
        approvalScope: policyRecord?.scope,
        durationMs: input.durationMs,
        revision,
        diffBadge,
        errorCode: input.result.isError ? input.result.error?.code : undefined,
        errorMessage: input.result.isError
          ? input.result.error?.message
          : undefined,
        structuredResultJson,
        observationJson,
      });

      const entry: TimelineEntry = {
        index: input.index,
        callId: input.callId,
        phaseId: input.phaseId,
        phaseLabel: input.phaseLabel,
        toolName: input.toolName,
        tier: input.tier,
        targetPath: input.targetPath,
        summary: input.summary,
        status: entryStatus,
        outcomeCode,
        policySource,
        durationMs: input.durationMs,
        revision,
        beforeRevision: input.beforeRevision,
        afterRevision: revision,
        ...(input.result.isError && input.result.error
          ? {
              errorCode: input.result.error.code,
              message: input.result.error.message,
            }
          : {}),
        ...(observationJson ? { observationJson } : {}),
        ...(diffBadge ? { diffBadge } : {}),
        humanOutput,
        systemOutput,
      };

      if (
        outcomeCode === 'TOOL_APPROVED' ||
        outcomeCode === 'TOOL_POLICY_DENIED' ||
        outcomeCode === 'TOOL_GUARD_BLOCKED'
      ) {
        const receipt = buildDecisionFeedbackReceipt({
          callId: input.callId,
          stepIndex: input.index,
          toolName: input.toolName,
          targetPath: input.targetPath,
          outcomeCode,
          scope: policyRecord?.scope,
          revision,
          humanOutput,
        });
        const prevApproval = approvalStore.getValue();
        approvalStore.setValue({
          ...prevApproval,
          lastDecisionFeedback: receipt,
          decisionReceipts: [receipt, ...prevApproval.decisionReceipts].slice(
            0,
            25
          ),
        });
        if (
          policyRecord?.wasHumanDecision ||
          outcomeCode === 'TOOL_POLICY_DENIED'
        ) {
          uiStore.setValue({
            ...uiStore.getValue(),
            selectedCallId: input.callId,
          });
        }
      }

      const prevTimeline = timelineStore.getValue();
      timelineStore.setValue({
        entries: [...prevTimeline.entries, entry],
        totalAllowed:
          prevTimeline.totalAllowed + (entryStatus === 'allowed' ? 1 : 0),
        totalApproved:
          prevTimeline.totalApproved + (entryStatus === 'approved' ? 1 : 0),
        totalDenied:
          prevTimeline.totalDenied + (entryStatus === 'denied' ? 1 : 0),
        totalBlockedGuard:
          prevTimeline.totalBlockedGuard +
          (entryStatus === 'blocked-guard' ? 1 : 0),
        totalFailed:
          prevTimeline.totalFailed + (entryStatus === 'failed' ? 1 : 0),
      });
    },
    [approvalStore, controller, timelineStore, uiStore, workspaceStore]
  );

  const executeSingleStep = async (
    step: ToolCallPlanStep,
    signal: AbortSignal
  ): Promise<boolean> => {
    activeCallMetaRef.current = {
      callId: step.callId,
      stepIndex: step.index,
      phaseId: step.phaseId,
      phaseLabel: step.phaseLabel,
      targetPath: step.targetPath,
      summary: step.summary,
      rationale: step.rationale,
    };
    playbackStore.setValue({
      ...playbackStore.getValue(),
      activeCallId: step.callId,
    });

    const beforeRevision = workspaceStore.getValue().revision;
    const startedMs = performance.now();
    const result = await controller.runtime.executeModelToolCall(
      {
        id: step.callId,
        name: step.toolName,
        arguments: step.arguments,
      },
      {
        signal,
        evaluatePolicy,
        context: {
          source: 'model',
          mode: 'agent',
          sessionId: 'tool-policy-editor-200',
          revision: beforeRevision,
        },
      }
    );

    if (
      signal.aborted &&
      result.isError &&
      result.error?.code === TOOL_CALL_ERROR_CODES.CANCELLED
    ) {
      return false;
    }

    const durationMs = Math.max(0, Math.round(performance.now() - startedMs));
    recordToolCallOutcome({
      index: step.index,
      callId: step.callId,
      phaseId: step.phaseId,
      phaseLabel: step.phaseLabel,
      toolName: step.toolName,
      tier: step.tier,
      targetPath: step.targetPath,
      summary: step.summary,
      result,
      beforeRevision,
      durationMs,
    });

    return true;
  };

  const runPlaybackLoop = async (mode: 'continuous' | 'single') => {
    const startPb = playbackStore.getValue();
    if (startPb.currentIndex >= planSteps.length) {
      playbackStore.setValue({
        ...startPb,
        status: 'completed',
        finishedAt: startPb.finishedAt ?? Date.now(),
        activeCallId: null,
      });
      return;
    }

    pauseRequestedRef.current = false;
    abortControllerRef.current?.abort();
    const ac = new AbortController();
    abortControllerRef.current = ac;
    loopRunIdRef.current += 1;
    const runId = loopRunIdRef.current;

    playbackStore.setValue({
      ...startPb,
      status: 'running',
      startedAt: startPb.startedAt ?? Date.now(),
      finishedAt: null,
    });

    for (let idx = startPb.currentIndex; idx < planSteps.length; idx += 1) {
      if (ac.signal.aborted || runId !== loopRunIdRef.current) return;
      if (pauseRequestedRef.current) {
        playbackStore.setValue({
          ...playbackStore.getValue(),
          status: 'paused',
          activeCallId: null,
        });
        return;
      }

      const step = planSteps[idx]!;
      const completedStep = await executeSingleStep(step, ac.signal);
      if (
        !completedStep ||
        ac.signal.aborted ||
        runId !== loopRunIdRef.current
      ) {
        return;
      }

      const nextIndex = idx + 1;
      const doneAll = nextIndex >= planSteps.length;
      const pbAfter = playbackStore.getValue();

      if (mode === 'single') {
        playbackStore.setValue({
          ...pbAfter,
          currentIndex: nextIndex,
          status: doneAll ? 'completed' : 'paused',
          finishedAt: doneAll ? Date.now() : null,
          activeCallId: null,
        });
        return;
      }

      playbackStore.setValue({
        ...pbAfter,
        currentIndex: nextIndex,
        status: doneAll
          ? 'completed'
          : pauseRequestedRef.current
            ? 'paused'
            : 'running',
        finishedAt: doneAll ? Date.now() : null,
        activeCallId: doneAll ? null : pbAfter.activeCallId,
      });

      if (doneAll || pauseRequestedRef.current) return;

      const delay = PLAYBACK_SPEED_DELAY_MS[playbackStore.getValue().speed];
      if (delay > 0 || nextIndex % 8 === 0) {
        const keepGoing = await waitMs(delay, ac.signal);
        if (!keepGoing || runId !== loopRunIdRef.current) return;
      }
    }
  };

  useToolPolicyBusinessGuard(
    'startReplay',
    (_payload, ctl) => {
      const status = playbackStore.getValue().status;
      if (status === 'running' || status === 'awaiting-approval') {
        ctl.abort('이미 실행 중이거나 승인 대기 상태입니다.');
      }
    },
    { priority: 100 }
  );

  useToolPolicyBusinessGuard(
    'stepOnce',
    (_payload, ctl) => {
      const pb = playbackStore.getValue();
      if (pb.status === 'running' || pb.status === 'awaiting-approval') {
        ctl.abort('실행 중에는 1단계 실행을 중복 호출할 수 없습니다.');
        return;
      }
      if (pb.currentIndex >= planSteps.length) {
        ctl.abort('200개 호출이 모두 완료되었습니다.');
      }
    },
    { priority: 100 }
  );

  useToolPolicyBusinessGuard(
    'resolveApproval',
    (payload, ctl) => {
      const pending = approvalStore.getValue().pending;
      if (!pending.some((item) => item.id === payload.approvalId)) {
        ctl.abort('해당 승인 요청을 찾을 수 없습니다.');
      }
    },
    { priority: 100 }
  );

  useToolPolicyBusinessGuard(
    'saveManualFileEdit',
    (payload, ctl) => {
      const target = workspaceStore
        .getValue()
        .files.find((f) => f.path === payload.path);
      if (!target) {
        ctl.abort(`대상 파일 '${payload.path}'을 찾을 수 없습니다.`);
        return;
      }
      if (target.secret) {
        policyStore.setValue({
          ...policyStore.getValue(),
          lastGuardBanner: `보호된 경로(${payload.path})는 직접 편집할 수 없습니다.`,
        });
        ctl.abort(
          `보호된 자격증명 파일 '${payload.path}'은 편집할 수 없습니다.`
        );
      }
    },
    { priority: 100 }
  );

  useToolPolicyBusinessGuard(
    'createManualFile',
    (payload, ctl) => {
      const existingPaths = workspaceStore
        .getValue()
        .files.map((file) => file.path);
      const check = validateNewFilePath(payload.path, existingPaths);
      if (!check.ok) {
        ctl.abort(check.error);
      }
    },
    { priority: 100 }
  );

  useToolPolicyBusinessGuard(
    'deleteManualFile',
    (payload, ctl) => {
      if (PROTECTED_DELETE_PATHS.has(payload.path)) {
        const reason = `보호된 경로(${payload.path}) 삭제는 정책 가드에서 영구 차단됩니다.`;
        policyStore.setValue({
          ...policyStore.getValue(),
          lastGuardBanner: reason,
        });
        ctl.abort(reason);
      }
    },
    { priority: 100 }
  );

  useToolPolicyBusinessGuard(
    'runLiveCodingPrompt',
    (payload, ctl) => {
      if (!payload.prompt.trim()) {
        ctl.abort('실행할 프롬프트를 입력해 주세요.');
        return;
      }
      const ag = agentStore.getValue();
      if (ag.status === 'running' || ag.status === 'awaiting-approval') {
        ctl.abort('이미 AI 코딩 작업이 실행 중입니다.');
        return;
      }
      const pb = playbackStore.getValue();
      if (pb.status === 'running' || pb.status === 'awaiting-approval') {
        ctl.abort('200-Call 시뮬레이션이 실행 중입니다. 먼저 중지해 주세요.');
      }
    },
    { priority: 100 }
  );

  useToolPolicyBusinessCommandHandler('startReplay', () => {
    stopCompareTimer();
    const curCmp = compareStore.getValue();
    if (curCmp.replayMode !== 'idle' || curCmp.afterRevision !== null) {
      compareStore.setValue({
        ...curCmp,
        afterRevision: null,
        replayMode: 'idle',
        abShowing: 'after',
        activeCallLabel: null,
      });
    }
    void runPlaybackLoop('continuous');
  });

  useToolPolicyBusinessCommandHandler('stepOnce', () => {
    stopCompareTimer();
    const curCmp = compareStore.getValue();
    if (curCmp.replayMode !== 'idle' || curCmp.afterRevision !== null) {
      compareStore.setValue({
        ...curCmp,
        afterRevision: null,
        replayMode: 'idle',
        abShowing: 'after',
        activeCallLabel: null,
      });
    }
    void runPlaybackLoop('single');
  });

  useToolPolicyBusinessCommandHandler('pauseReplay', () => {
    pauseRequestedRef.current = true;
    const pb = playbackStore.getValue();
    if (pb.status === 'running') {
      playbackStore.setValue({
        ...pb,
        status: 'paused',
      });
    }
  });

  useToolPolicyBusinessCommandHandler('abortReplay', () => {
    pauseRequestedRef.current = true;
    loopRunIdRef.current += 1;
    abortControllerRef.current?.abort();
    controller.runtime.approvalQueue.denyAll();
    playbackStore.setValue({
      ...playbackStore.getValue(),
      status: 'aborted',
      activeCallId: null,
      finishedAt: Date.now(),
    });
  });

  useToolPolicyBusinessCommandHandler('resetWorkspace', () => {
    pauseRequestedRef.current = true;
    stopCompareTimer();
    loopRunIdRef.current += 1;
    abortControllerRef.current?.abort();
    agentAbortRef.current?.abort();
    approvalScopeByCallIdRef.current.clear();
    liveCallMetaByIdRef.current.clear();
    activeCallMetaRef.current = null;
    controller.runtime.approvalQueue.denyAll();
    controller.runtime.clearObservations();
    controller.policyDecisionByCallId.clear();
    controller.lastDiffByCallId.clear();

    const currentPreset = policyStore.getValue().preset;
    workspaceStore.setValue(controller.getInitialWorkspaceState());
    playbackStore.setValue({
      ...controller.getInitialPlaybackState(),
      speed: playbackStore.getValue().speed,
    });
    policyStore.setValue(controller.getInitialPolicyState(currentPreset));
    timelineStore.setValue(controller.getInitialTimelineState());
    approvalStore.setValue(controller.getInitialApprovalState());
    compareStore.setValue(controller.getInitialCompareState());
    uiStore.setValue({
      ...uiStore.getValue(),
      selectedPath: 'index.html',
      selectedCallId: null,
      manualDraft: null,
    });
    const prevAgent = agentStore.getValue();
    agentStore.setValue({
      ...prevAgent,
      status: 'idle',
      turns: [],
      lastError: null,
      activeCallCount: 0,
    });
  });

  useToolPolicyBusinessCommandHandler('applyPolicyPreset', (payload) => {
    const presetConfig = POLICY_PRESETS[payload.preset];
    policyStore.setValue({
      preset: payload.preset,
      rules: { ...presetConfig.rules },
      overrides: {
        allowedTools: [],
        allowedTiers: [],
        autoApproveRemaining: false,
      },
      lastGuardBanner: null,
    });
  });

  useToolPolicyBusinessCommandHandler('setTierPolicy', (payload) => {
    const prev = policyStore.getValue();
    policyStore.setValue({
      ...prev,
      rules: {
        ...prev.rules,
        [payload.tier]: payload.decision,
      },
    });
  });

  useToolPolicyBusinessCommandHandler('setPlaybackSpeed', (payload) => {
    const prev = playbackStore.getValue();
    playbackStore.setValue({
      ...prev,
      speed: payload.speed,
    });
  });

  useToolPolicyBusinessCommandHandler('clearSessionOverrides', () => {
    const prev = policyStore.getValue();
    policyStore.setValue({
      ...prev,
      overrides: {
        allowedTools: [],
        allowedTiers: [],
        autoApproveRemaining: false,
      },
    });
  });

  useToolPolicyBusinessCommandHandler('resolveApproval', (payload) => {
    const pendingItem = approvalStore
      .getValue()
      .pending.find((item) => item.id === payload.approvalId);
    if (!pendingItem) return;

    if (payload.decision === 'allow') {
      const prevPolicy = policyStore.getValue();
      if (payload.scope === 'tool-session') {
        const nextTools = prevPolicy.overrides.allowedTools.includes(
          pendingItem.name
        )
          ? prevPolicy.overrides.allowedTools
          : [...prevPolicy.overrides.allowedTools, pendingItem.name];
        policyStore.setValue({
          ...prevPolicy,
          overrides: {
            ...prevPolicy.overrides,
            allowedTools: nextTools,
          },
        });
      } else if (payload.scope === 'tier-session') {
        const nextTiers = prevPolicy.overrides.allowedTiers.includes(
          pendingItem.tier
        )
          ? prevPolicy.overrides.allowedTiers
          : [...prevPolicy.overrides.allowedTiers, pendingItem.tier];
        policyStore.setValue({
          ...prevPolicy,
          overrides: {
            ...prevPolicy.overrides,
            allowedTiers: nextTiers,
          },
        });
      } else if (payload.scope === 'all-remaining') {
        policyStore.setValue({
          ...prevPolicy,
          overrides: {
            ...prevPolicy.overrides,
            autoApproveRemaining: true,
          },
        });
      }
    }

    approvalStore.setValue({
      ...approvalStore.getValue(),
      resolvedCount: approvalStore.getValue().resolvedCount + 1,
    });

    approvalScopeByCallIdRef.current.set(pendingItem.toolCallId, payload.scope);

    const pb = playbackStore.getValue();
    if (pb.status === 'awaiting-approval') {
      playbackStore.setValue({
        ...pb,
        status: 'running',
      });
    }
    const ag = agentStore.getValue();
    if (ag.status === 'awaiting-approval') {
      agentStore.setValue({
        ...ag,
        status: 'running',
      });
    }

    controller.runtime.approvalQueue.resolve(
      payload.approvalId,
      payload.decision
    );
  });

  useToolPolicyBusinessCommandHandler('saveManualFileEdit', async (payload) => {
    stopCompareTimer();
    liveCallSeqRef.current += 1;
    const seq = liveCallSeqRef.current;
    const callId = `manual-${String(seq).padStart(3, '0')}`;
    const stepIndex = timelineStore.getValue().entries.length + 1;
    const summary = payload.summary ?? `직접 코드 편집 (${payload.path})`;
    const meta: ActiveCallMeta = {
      callId,
      stepIndex,
      phaseId: 0,
      phaseLabel: '직접 편집',
      targetPath: payload.path,
      summary,
      rationale: '사용자가 에디터에서 직접 수정하고 스냅샷을 저장했습니다.',
    };
    liveCallMetaByIdRef.current.set(callId, meta);
    activeCallMetaRef.current = meta;

    const beforeRevision = workspaceStore.getValue().revision;
    const startedMs = performance.now();
    const result = await controller.runtime.executeModelToolCall(
      {
        id: callId,
        name: 'editor.writeFile',
        arguments: {
          path: payload.path,
          source: payload.source,
          summary,
        },
      },
      {
        context: {
          source: 'local',
          mode: 'direct',
          sessionId: 'manual-direct-editor',
          revision: beforeRevision,
        },
        evaluatePolicy: () => {
          controller.policyDecisionByCallId.set(callId, {
            source: 'manual-direct',
            reason:
              '사용자가 직접 코드 에디터에서 수정하고 스냅샷으로 저장했습니다.',
            wasHumanDecision: false,
          });
          return 'allow';
        },
      }
    );

    const durationMs = Math.max(0, Math.round(performance.now() - startedMs));
    recordToolCallOutcome({
      index: stepIndex,
      callId,
      phaseId: 0,
      phaseLabel: '직접 편집',
      toolName: 'editor.writeFile',
      tier: 'patch',
      targetPath: payload.path,
      summary,
      result,
      beforeRevision,
      durationMs,
    });

    const ui = uiStore.getValue();
    if (ui.manualDraft?.path === payload.path) {
      uiStore.setValue({
        ...ui,
        manualDraft: null,
      });
    }
    const cmp = compareStore.getValue();
    if (cmp.afterRevision !== null) {
      compareStore.setValue({
        ...cmp,
        afterRevision: null,
      });
    }
  });

  useToolPolicyBusinessCommandHandler('createManualFile', async (payload) => {
    stopCompareTimer();
    const existingPaths = workspaceStore.getValue().files.map((f) => f.path);
    const check = validateNewFilePath(payload.path, existingPaths);
    if (!check.ok) return;

    const cleanPath = check.path;
    const language = payload.language ?? inferLanguageFromPath(cleanPath);
    const source =
      payload.source ?? createStarterSourceForFile(cleanPath, language);

    liveCallSeqRef.current += 1;
    const callId = `manual-${String(liveCallSeqRef.current).padStart(3, '0')}`;
    const stepIndex = timelineStore.getValue().entries.length + 1;
    const summary = `새 파일 생성 (${cleanPath})`;
    const meta: ActiveCallMeta = {
      callId,
      stepIndex,
      phaseId: 0,
      phaseLabel: '직접 편집',
      targetPath: cleanPath,
      summary,
      rationale: '사용자가 직접 편집 모드에서 새 파일을 생성했습니다.',
    };
    liveCallMetaByIdRef.current.set(callId, meta);
    activeCallMetaRef.current = meta;

    const beforeRevision = workspaceStore.getValue().revision;
    const startedMs = performance.now();
    const result = await controller.runtime.executeModelToolCall(
      {
        id: callId,
        name: 'workspace.createFile',
        arguments: { path: cleanPath, language, source },
      },
      {
        context: {
          source: 'local',
          mode: 'direct',
          sessionId: 'manual-direct-editor',
          revision: beforeRevision,
        },
        evaluatePolicy: () => {
          controller.policyDecisionByCallId.set(callId, {
            source: 'manual-direct',
            reason:
              '사용자가 직접 코드 에디터에서 새 파일을 생성하고 스냅샷으로 저장했습니다.',
            wasHumanDecision: false,
          });
          return 'allow';
        },
      }
    );

    const durationMs = Math.max(0, Math.round(performance.now() - startedMs));
    recordToolCallOutcome({
      index: stepIndex,
      callId,
      phaseId: 0,
      phaseLabel: '직접 편집',
      toolName: 'workspace.createFile',
      tier: 'structural',
      targetPath: cleanPath,
      summary,
      result,
      beforeRevision,
      durationMs,
    });

    uiStore.setValue({
      ...uiStore.getValue(),
      selectedPath: cleanPath,
      manualDraft: null,
    });
  });

  useToolPolicyBusinessCommandHandler('deleteManualFile', async (payload) => {
    stopCompareTimer();
    liveCallSeqRef.current += 1;
    const callId = `manual-${String(liveCallSeqRef.current).padStart(3, '0')}`;
    const stepIndex = timelineStore.getValue().entries.length + 1;
    const summary = `파일 삭제 (${payload.path})`;
    const meta: ActiveCallMeta = {
      callId,
      stepIndex,
      phaseId: 0,
      phaseLabel: '직접 편집',
      targetPath: payload.path,
      summary,
      rationale: '사용자가 직접 편집 모드에서 파일을 삭제했습니다.',
    };
    liveCallMetaByIdRef.current.set(callId, meta);
    activeCallMetaRef.current = meta;

    const beforeRevision = workspaceStore.getValue().revision;
    const startedMs = performance.now();
    const result = await controller.runtime.executeModelToolCall(
      {
        id: callId,
        name: 'workspace.deleteFile',
        arguments: {
          path: payload.path,
          reason: 'User direct workspace delete',
        },
      },
      {
        context: {
          source: 'local',
          mode: 'direct',
          sessionId: 'manual-direct-editor',
          revision: beforeRevision,
        },
        evaluatePolicy: () => {
          controller.policyDecisionByCallId.set(callId, {
            source: 'manual-direct',
            reason: '사용자가 직접 코드 에디터에서 파일을 삭제했습니다.',
            wasHumanDecision: false,
          });
          return 'allow';
        },
      }
    );

    const durationMs = Math.max(0, Math.round(performance.now() - startedMs));
    recordToolCallOutcome({
      index: stepIndex,
      callId,
      phaseId: 0,
      phaseLabel: '직접 편집',
      toolName: 'workspace.deleteFile',
      tier: 'destructive',
      targetPath: payload.path,
      summary,
      result,
      beforeRevision,
      durationMs,
    });

    const ui = uiStore.getValue();
    if (ui.manualDraft?.path === payload.path) {
      uiStore.setValue({
        ...ui,
        manualDraft: null,
      });
    }
  });

  useToolPolicyBusinessCommandHandler('saveOpenRouterKey', (payload) => {
    saveOpenRouterApiKey(payload.apiKey);
    const prev = agentStore.getValue();
    agentStore.setValue({
      ...prev,
      hasApiKey: payload.apiKey.trim().length > 0,
      maskedApiKey: maskOpenRouterKey(payload.apiKey),
      lastError: null,
    });
  });

  useToolPolicyBusinessCommandHandler('clearOpenRouterKey', () => {
    clearStoredOpenRouterApiKey();
    const prev = agentStore.getValue();
    agentStore.setValue({
      ...prev,
      hasApiKey: false,
      maskedApiKey: '',
    });
  });

  useToolPolicyBusinessCommandHandler('setAgentModel', (payload) => {
    const prev = agentStore.getValue();
    agentStore.setValue({
      ...prev,
      model: payload.model,
    });
  });

  useToolPolicyBusinessCommandHandler('stopLiveCodingPrompt', () => {
    agentAbortRef.current?.abort();
    controller.runtime.approvalQueue.denyAll();
    const prev = agentStore.getValue();
    agentStore.setValue({
      ...prev,
      status: 'idle',
    });
  });

  useToolPolicyBusinessCommandHandler(
    'runLiveCodingPrompt',
    async (payload) => {
      const promptText = payload.prompt.trim();
      const apiKey = getStoredOpenRouterApiKey();
      const chosenModel =
        payload.model?.trim() ||
        agentStore.getValue().model ||
        'openai/gpt-4.1-mini';

      if (!apiKey && liveCodingRunner === runOpenRouterLiveCodingTurn) {
        agentStore.setValue({
          ...agentStore.getValue(),
          status: 'error',
          lastError:
            'OpenRouter API 키를 먼저 입력해 주세요 (브라우저 localStorage에만 저장됩니다).',
        });
        return;
      }

      stopCompareTimer();
      const curCmp = compareStore.getValue();
      if (curCmp.replayMode !== 'idle' || curCmp.afterRevision !== null) {
        compareStore.setValue({
          ...curCmp,
          afterRevision: null,
          replayMode: 'idle',
          abShowing: 'after',
          activeCallLabel: null,
        });
      }

      agentAbortRef.current?.abort();
      const ac = new AbortController();
      agentAbortRef.current = ac;

      const beforeTurnRevision = workspaceStore.getValue().revision;
      const priorTurns = agentStore.getValue().turns;

      agentStore.setValue({
        ...agentStore.getValue(),
        workspaceMode: 'live-coding',
        status: 'running',
        model: chosenModel,
        lastError: null,
        activeCallCount: 0,
      });

      const toolManager = controller.runtime.asToolManager({
        evaluatePolicy: evaluateLiveAgentPolicy,
        getCurrentRevision: () => workspaceStore.getValue().revision,
        onToolCallStarted: (call: ModelToolCall) => {
          const callId = String(call.id ?? '');
          const args = call.arguments ?? {};
          const targetPath =
            typeof args.path === 'string' ? args.path : '(workspace)';
          const toolName = call.name as ToolEditorName;
          const stepIndex = timelineStore.getValue().entries.length + 1;
          const summary =
            typeof args.summary === 'string' && args.summary.trim()
              ? args.summary.trim()
              : `AI ${toolName} (${targetPath})`;
          const meta: ActiveCallMeta = {
            callId,
            stepIndex,
            phaseId: 0,
            phaseLabel: '실제 AI 코딩',
            targetPath,
            summary,
            rationale: `AI 에이전트가 '${promptText.slice(0, 60)}' 요청을 수행하기 위해 ${toolName}을 호출했습니다.`,
          };
          liveCallMetaByIdRef.current.set(callId, meta);
          activeCallMetaRef.current = meta;
        },
        onToolCallSettled: ({ call, result, beforeRevision, durationMs }) => {
          const callId = String(call.id ?? '');
          const meta = liveCallMetaByIdRef.current.get(callId);
          const toolName = call.name as ToolEditorName;
          const args = call.arguments ?? {};
          const targetPath =
            meta?.targetPath ??
            (typeof args.path === 'string' ? args.path : '(workspace)');
          const stepIndex =
            meta?.stepIndex ?? timelineStore.getValue().entries.length + 1;
          const summary = meta?.summary ?? `AI ${toolName} (${targetPath})`;

          recordToolCallOutcome({
            index: stepIndex,
            callId,
            phaseId: 0,
            phaseLabel: '실제 AI 코딩',
            toolName,
            tier: TOOL_TIER_MAP[toolName] ?? 'structural',
            targetPath,
            summary,
            result,
            beforeRevision,
            durationMs,
          });

          const curAgent = agentStore.getValue();
          agentStore.setValue({
            ...curAgent,
            activeCallCount: curAgent.activeCallCount + 1,
          });
        },
      });

      const history = priorTurns.slice(-6).flatMap((t) => [
        { role: 'user' as const, content: t.prompt },
        { role: 'assistant' as const, content: t.reply },
      ]);

      try {
        const response = await liveCodingRunner({
          apiKey,
          model: chosenModel,
          prompt: promptText,
          history,
          workspaceSummary: buildLiveWorkspaceSummary(
            workspaceStore.getValue().files
          ),
          toolManager,
          signal: ac.signal,
          sessionId: `live-ai-${Date.now()}`,
        });

        if (ac.signal.aborted) return;

        const afterTurnRevision = workspaceStore.getValue().revision;
        const settledAgent = agentStore.getValue();
        const turn: LiveCodingTurn = {
          id: `turn-${Date.now()}`,
          prompt: promptText,
          reply: response.text,
          model: chosenModel,
          toolCallCount: Math.max(
            response.toolCallCount,
            settledAgent.activeCallCount
          ),
          beforeRevision: beforeTurnRevision,
          afterRevision: afterTurnRevision,
          timestamp: Date.now(),
        };

        agentStore.setValue({
          ...settledAgent,
          status: 'idle',
          turns: [...settledAgent.turns, turn],
          lastError: null,
        });
      } catch (error) {
        if (ac.signal.aborted) {
          agentStore.setValue({
            ...agentStore.getValue(),
            status: 'idle',
          });
          return;
        }
        const message =
          error instanceof Error
            ? error.message
            : 'OpenRouter 호출 중 오류가 발생했습니다.';
        agentStore.setValue({
          ...agentStore.getValue(),
          status: 'error',
          lastError: message,
        });
      }
    }
  );

  useToolPolicyBusinessObserver('abortReplay', () => {
    pauseRequestedRef.current = true;
  });

  useToolPolicyLayoutCommandHandler('selectFile', (payload) => {
    uiStore.setValue({
      ...uiStore.getValue(),
      selectedPath: payload.path,
    });
  });

  useToolPolicyLayoutCommandHandler('selectTimelineCall', (payload) => {
    uiStore.setValue({
      ...uiStore.getValue(),
      selectedCallId: payload.callId,
    });
  });

  useToolPolicyLayoutCommandHandler('setTimelineFilter', (payload) => {
    uiStore.setValue({
      ...uiStore.getValue(),
      timelineFilter: payload.filter,
    });
  });

  useToolPolicyLayoutCommandHandler('setFollowActiveFile', (payload) => {
    uiStore.setValue({
      ...uiStore.getValue(),
      followActiveFile: payload.enabled,
    });
  });

  useToolPolicyLayoutCommandHandler('setPreviewEnabled', (payload) => {
    uiStore.setValue({
      ...uiStore.getValue(),
      previewEnabled: payload.enabled,
    });
  });

  useToolPolicyLayoutCommandHandler('setInspectorTab', (payload) => {
    uiStore.setValue({
      ...uiStore.getValue(),
      inspectorTab: payload.tab,
    });
  });

  useToolPolicyLayoutCommandHandler('dismissDecisionFeedback', () => {
    approvalStore.setValue({
      ...approvalStore.getValue(),
      lastDecisionFeedback: null,
    });
  });

  useToolPolicyLayoutCommandHandler('setPreviewCompareMode', (payload) => {
    stopCompareTimer();
    const prev = compareStore.getValue();
    compareStore.setValue({
      ...prev,
      previewMode: payload.mode,
      replayMode: 'idle',
      abShowing: payload.mode === 'before-only' ? 'before' : 'after',
    });
  });

  useToolPolicyLayoutCommandHandler('setCodeViewMode', (payload) => {
    compareStore.setValue({
      ...compareStore.getValue(),
      codeMode: payload.mode,
    });
  });

  useToolPolicyLayoutCommandHandler('setWorkspaceMode', (payload) => {
    const prev = agentStore.getValue();
    agentStore.setValue({
      ...prev,
      workspaceMode: payload.mode,
      lastError: null,
    });
  });

  useToolPolicyLayoutCommandHandler('setManualDraft', (payload) => {
    uiStore.setValue({
      ...uiStore.getValue(),
      manualDraft: payload.draft,
    });
  });

  useToolPolicyLayoutCommandHandler('setCompareRange', (payload) => {
    stopCompareTimer();
    const prev = compareStore.getValue();
    compareStore.setValue({
      ...prev,
      beforeRevision: Math.max(0, payload.beforeRevision),
      afterRevision: payload.afterRevision,
      replayMode: 'idle',
      ...(payload.label !== undefined
        ? { activeCallLabel: payload.label }
        : { activeCallLabel: null }),
    });
  });

  useToolPolicyLayoutCommandHandler('compareSelectedCall', (payload) => {
    stopCompareTimer();
    const entry = timelineStore
      .getValue()
      .entries.find((item) => item.callId === payload.callId);
    if (!entry) return;

    const prevUi = uiStore.getValue();
    const ws = workspaceStore.getValue();
    const targetExists = ws.snapshots.some((snap) =>
      snap.files.some((f) => f.path === entry.targetPath)
    );
    uiStore.setValue({
      ...prevUi,
      selectedCallId: entry.callId,
      ...(targetExists ? { selectedPath: entry.targetPath } : {}),
      followActiveFile: false,
    });

    compareStore.setValue({
      ...compareStore.getValue(),
      previewMode: 'split-compare',
      codeMode: 'before-after-diff',
      beforeRevision: entry.beforeRevision,
      afterRevision: entry.afterRevision,
      replayMode: 'idle',
      abShowing: 'after',
      activeCallLabel: `#${entry.index} ${entry.toolName} (${entry.targetPath})`,
    });
  });

  useToolPolicyLayoutCommandHandler('flipBeforeAfter', () => {
    stopCompareTimer();
    const prev = compareStore.getValue();
    const nextPreviewMode =
      prev.previewMode === 'before-only' ? 'live' : 'before-only';
    compareStore.setValue({
      ...prev,
      previewMode: nextPreviewMode,
      replayMode: 'idle',
      abShowing: nextPreviewMode === 'before-only' ? 'before' : 'after',
    });
  });

  useToolPolicyLayoutCommandHandler('stopCompareReplay', () => {
    stopCompareTimer();
    const prev = compareStore.getValue();
    if (prev.replayMode !== 'idle') {
      compareStore.setValue({
        ...prev,
        replayMode: 'idle',
      });
    }
  });

  useToolPolicyLayoutCommandHandler('startCompareReplay', (payload) => {
    stopCompareTimer();
    const ws = workspaceStore.getValue();
    const maxRev = ws.revision;
    if (maxRev <= 0) return;

    if (payload.mode === 'ab-flip') {
      compareStore.setValue({
        ...compareStore.getValue(),
        previewMode: 'before-only',
        replayMode: 'ab-flip',
        abShowing: 'before',
      });
      compareReplayTimerRef.current = globalThis.setInterval(() => {
        const cur = compareStore.getValue();
        if (cur.replayMode !== 'ab-flip') {
          stopCompareTimer();
          return;
        }
        const nextShowing = cur.abShowing === 'before' ? 'after' : 'before';
        compareStore.setValue({
          ...cur,
          abShowing: nextShowing,
          previewMode: nextShowing === 'before' ? 'before-only' : 'live',
        });
      }, 1100);
      return;
    }

    // 'progression': scrub from rev.0 to latest maxRev smoothly
    const startRev = 0;
    const stepSize = Math.max(1, Math.ceil(maxRev / 32));
    compareStore.setValue({
      ...compareStore.getValue(),
      previewMode: 'live',
      codeMode: 'before-after-diff',
      beforeRevision: 0,
      afterRevision: startRev,
      replayMode: 'progression',
      abShowing: 'after',
      activeCallLabel: `전→후 순차 재생 (rev.0 → rev.${maxRev})`,
    });

    compareReplayTimerRef.current = globalThis.setInterval(() => {
      const cur = compareStore.getValue();
      if (cur.replayMode !== 'progression') {
        stopCompareTimer();
        return;
      }
      const currentAfter = cur.afterRevision ?? 0;
      const latestRev = workspaceStore.getValue().revision;
      if (currentAfter >= latestRev) {
        stopCompareTimer();
        compareStore.setValue({
          ...cur,
          afterRevision: latestRev,
          replayMode: 'idle',
        });
        return;
      }
      const nextRev = Math.min(latestRev, currentAfter + stepSize);
      const reachedEnd = nextRev >= latestRev;
      if (reachedEnd) stopCompareTimer();
      compareStore.setValue({
        ...cur,
        afterRevision: nextRev,
        replayMode: reachedEnd ? 'idle' : 'progression',
      });
    }, 180);
  });

  return <>{children}</>;
}
