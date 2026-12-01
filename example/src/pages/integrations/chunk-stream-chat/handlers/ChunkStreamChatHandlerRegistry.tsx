import {
  createToolApprovalQueue,
  createToolCallError,
  createToolCallSuccess,
  createToolExecutionProvenance,
  createToolObservationSink,
  measureToolOutputBytes,
  TOOL_CALL_ERROR_CODES,
  type ToolDefinition,
  toToolCallRequest,
} from '@context-action/tool-protocol';
import type React from 'react';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  type AssistantChatMessage,
  appendGuardTrace,
  appendTimelineMark,
  applyStreamChunk,
  computeSimpleDigest,
  confirmOptimisticTurn,
  createOptimisticTurn,
  GraphemeTypewriter,
  INITIAL_FAULT_CONFIG,
  INITIAL_STREAM_CONFIG,
  markTurnFailed,
  rollbackFailedTurn,
  type ScriptedToolProposal,
  sealAssistantMessage,
  type ToolName,
  updateDisplayedText,
  updateToolCardStatus,
  upsertToolCard,
} from '../business/chunk-stream-chat-rules';
import {
  useChunkChatAction,
  useChunkChatActionGuard,
  useChunkChatActionObserver,
  useChunkChatCommandHandler,
  useChunkChatLayoutAction,
  useChunkChatLayoutCommandHandler,
  useChunkChatRef,
  useChunkChatStore,
} from '../contexts/ChunkStreamChatContexts';
import {
  type ChunkStreamTransportPort,
  createHttpChunkStreamTransport,
  createSimulatorTransport,
} from '../runtime/chunkStreamTransport';

const TOOL_DEFINITIONS: Record<ToolName, ToolDefinition> = {
  inspect_stream_metrics: {
    name: 'inspect_stream_metrics',
    title: 'Inspect Stream Metrics',
    description:
      'Read current chunk-stream sequence progress and virtual viewport state.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: { scope: { type: 'string' } },
      required: ['scope'],
      additionalProperties: false,
    },
  },
  inspect_conversation_cache: {
    name: 'inspect_conversation_cache',
    title: 'Inspect Conversation Cache',
    description:
      'Inspect IndexedDB hot chunk residency and at-rest AES-GCM key state.',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: { namespace: { type: 'string' } },
      required: ['namespace'],
      additionalProperties: false,
    },
  },
  apply_stream_policy: {
    name: 'apply_stream_policy',
    title: 'Apply Adaptive Stream Policy',
    description:
      'Update live chunkWindowMs and revealMode after explicit user approval.',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        chunkWindowMs: { type: 'number' },
        revealMode: { type: 'string' },
      },
      required: ['chunkWindowMs'],
      additionalProperties: false,
    },
  },
  toggle_fault_resilience_profile: {
    name: 'toggle_fault_resilience_profile',
    title: 'Enable Fault Resilience Profile',
    description:
      'Enable Gap-Fill, Duplicate suppression, and fast reconnect delay policy.',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        injectGap: { type: 'boolean' },
        injectDuplicate: { type: 'boolean' },
        reconnectDelayMs: { type: 'number' },
      },
      required: ['injectGap', 'injectDuplicate'],
      additionalProperties: false,
    },
  },
  enable_at_rest_encryption: {
    name: 'enable_at_rest_encryption',
    title: 'Enable At-Rest AES-GCM Encryption',
    description:
      'Bind non-extractable WebCrypto AES-GCM-256 key to stored chunk records.',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        algorithm: { type: 'string' },
        extractable: { type: 'boolean' },
      },
      required: ['algorithm', 'extractable'],
      additionalProperties: false,
    },
  },
  purge_unsealed_cache: {
    name: 'purge_unsealed_cache',
    title: 'Purge Unsealed Hot Cache',
    description: 'Discard unsealed hot chunk buffers to reclaim local quota.',
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: 'object',
      properties: {
        scope: { type: 'string' },
        maxAgeMs: { type: 'number' },
      },
      required: ['scope'],
      additionalProperties: false,
    },
  },
};

export function ChunkStreamChatHandlerRegistry({
  children,
  simulatorStepDelayMs,
  reconnectDelayOverrideMs,
}: {
  children: React.ReactNode;
  simulatorStepDelayMs?: number;
  reconnectDelayOverrideMs?: number;
}) {
  const dispatchBusiness = useChunkChatAction();
  const dispatchLayout = useChunkChatLayoutAction();
  const viewportRef = useChunkChatRef('viewport');

  const messagesStore = useChunkChatStore('messages');
  const draftTextStore = useChunkChatStore('draftText');
  const transportModeStore = useChunkChatStore('transportMode');
  const revealModeStore = useChunkChatStore('revealMode');
  const connectionStateStore = useChunkChatStore('connectionState');
  const activeAssistantIdStore = useChunkChatStore('activeAssistantId');
  const streamConfigStore = useChunkChatStore('streamConfig');
  const faultConfigStore = useChunkChatStore('faultConfig');
  const guardTraceStore = useChunkChatStore('guardTrace');
  const toolObservationsStore = useChunkChatStore('toolObservations');
  const liveServerStatusStore = useChunkChatStore('liveServerStatus');
  const autoScrollPinnedStore = useChunkChatStore('autoScrollPinned');

  const mountedRef = useRef(true);
  const generationRef = useRef(0);
  const turnCounterRef = useRef(0);
  const traceCounterRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const activePromptRef = useRef<string>('');
  const activeMessageIdRef = useRef<string>('');
  const activeTurnSeedRef = useRef(0);
  const typewriterRef = useRef<GraphemeTypewriter | null>(null);
  const typewriterRafRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const simulatorTransport = useMemo(
    () => createSimulatorTransport(simulatorStepDelayMs),
    [simulatorStepDelayMs]
  );
  const httpTransport = useMemo(
    () => createHttpChunkStreamTransport('/chunk-stream-api/'),
    []
  );

  const getActiveTransport = useCallback((): ChunkStreamTransportPort => {
    return transportModeStore.getValue() === 'live-http'
      ? httpTransport
      : simulatorTransport;
  }, [httpTransport, simulatorTransport, transportModeStore]);

  const observationSink = useMemo(
    () =>
      createToolObservationSink((record) => {
        if (!mountedRef.current) return;
        let summary = record.serializedObservation;
        try {
          const parsed = JSON.parse(record.serializedObservation) as {
            type?: string;
            name?: string;
            source?: string;
            durationMs?: number;
          };
          summary = `[${parsed.type ?? 'event'}] ${parsed.name ?? 'tool'} · source=${parsed.source ?? 'model'} · ${parsed.durationMs ?? 0}ms`;
        } catch {
          // Keep raw serializedObservation string when not JSON
        }
        toolObservationsStore.setValue(
          [summary, ...toolObservationsStore.getValue()].slice(0, 12)
        );
      }),
    [toolObservationsStore]
  );

  const approvalQueue = useMemo(
    () =>
      createToolApprovalQueue({
        idPrefix: 'chunk-chat-approval',
        safeArgumentNames: [
          'chunkWindowMs',
          'revealMode',
          'scope',
          'namespace',
          'injectGap',
          'injectDuplicate',
          'reconnectDelayMs',
          'algorithm',
          'extractable',
          'maxAgeMs',
        ],
      }),
    []
  );

  const pushTrace = useCallback(
    (
      action: string,
      outcome: 'allowed' | 'blocked',
      reason: string,
      detail: string
    ) => {
      traceCounterRef.current += 1;
      guardTraceStore.setValue(
        appendGuardTrace(guardTraceStore.getValue(), {
          id: `trace-${traceCounterRef.current}`,
          action,
          outcome,
          reason,
          detail,
          timestamp: Date.now(),
        })
      );
    },
    [guardTraceStore]
  );

  const cancelTypewriterRaf = useCallback(() => {
    if (typewriterRafRef.current !== null) {
      cancelAnimationFrame(typewriterRafRef.current);
      typewriterRafRef.current = null;
    }
  }, []);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const scrollViewportToBottom = useCallback(() => {
    if (!autoScrollPinnedStore.getValue()) return;
    viewportRef.executeIfMounted((el) => {
      el.scrollTop = el.scrollHeight;
    });
  }, [autoScrollPinnedStore, viewportRef]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      activeAbortRef.current?.abort();
      cancelTypewriterRaf();
      clearReconnectTimer();
      approvalQueue.denyAll();
    };
  }, [approvalQueue, cancelTypewriterRaf, clearReconnectTimer]);

  const handleProposedTool = useCallback(
    async (
      assistantId: string,
      proposal: ScriptedToolProposal,
      signal: AbortSignal
    ) => {
      const startedAt = Date.now();
      const definition = TOOL_DEFINITIONS[proposal.toolName];
      const request = toToolCallRequest({
        id: proposal.callId,
        name: proposal.toolName,
        arguments: proposal.args,
      });

      if (proposal.readOnly) {
        messagesStore.setValue(
          upsertToolCard(messagesStore.getValue(), assistantId, {
            callId: proposal.callId,
            toolName: proposal.toolName,
            title: proposal.title,
            description: proposal.description,
            args: proposal.args,
            readOnly: true,
            riskLevel: proposal.riskLevel,
            category: proposal.category,
            impactSummary: proposal.impactSummary,
            status: 'running',
          })
        );

        const currentMsgs = messagesStore.getValue();
        const activeMsg = currentMsgs.find(
          (m): m is AssistantChatMessage =>
            m.id === assistantId && m.role === 'assistant'
        );

        let payload: Record<string, unknown>;
        let summaryText: string;

        if (proposal.toolName === 'inspect_conversation_cache') {
          const sealedCount = currentMsgs.filter(
            (m) => m.role === 'assistant' && m.sealed
          ).length;
          const config = streamConfigStore.getValue();
          payload = {
            sealedCount,
            encryptionEnabled: config.encryptionEnabled,
            hotBytes: Math.max(0, 4096 - config.purgedHotBytes),
          };
          summaryText = `sealed=${sealedCount}, encryption=${config.encryptionEnabled ? 'AES-GCM' : 'off'}, hotBytes=${String(payload.hotBytes)}B`;
        } else {
          payload = {
            sequence: activeMsg?.nextSequence ?? 0,
            chunkWindowMs: streamConfigStore.getValue().chunkWindowMs,
            revealMode: revealModeStore.getValue(),
            totalMessages: currentMsgs.length,
          };
          summaryText = `seq=${String(payload.sequence)}, window=${String(payload.chunkWindowMs)}ms, reveal=${String(payload.revealMode)}`;
        }

        const result = createToolCallSuccess(payload, {
          toolCallId: proposal.callId,
        });
        const elapsedMs = Date.now() - startedAt;

        observationSink({
          type: 'completed',
          toolCallId: proposal.callId,
          name: proposal.toolName,
          request,
          context: {
            source: 'model',
            mode: 'agent',
            sessionId: 'chunk-stream-chat-session',
          },
          timestamp: Date.now(),
          durationMs: elapsedMs,
          result,
          provenance: createToolExecutionProvenance({
            ownerId: 'chunk-stream-chat',
            state: 'completed',
            usedOutputBytes: measureToolOutputBytes(result),
            elapsedMs,
          }),
        });

        if (!mountedRef.current || signal.aborted) return;
        messagesStore.setValue(
          updateToolCardStatus(messagesStore.getValue(), proposal.callId, {
            status: 'completed',
            elapsedMs,
            resultSummary: summaryText,
          })
        );
        return;
      }

      const approvalPromise = approvalQueue.request({
        request,
        definition,
        context: {
          source: 'model',
          mode: 'agent',
          sessionId: 'chunk-stream-chat-session',
        },
        signal,
      });
      const approvalId = approvalQueue.store.getSnapshot()[0]?.id;

      messagesStore.setValue(
        upsertToolCard(messagesStore.getValue(), assistantId, {
          callId: proposal.callId,
          approvalId,
          toolName: proposal.toolName,
          title: proposal.title,
          description: proposal.description,
          args: proposal.args,
          readOnly: false,
          riskLevel: proposal.riskLevel,
          category: proposal.category,
          impactSummary: proposal.impactSummary,
          status: 'pending-approval',
        })
      );

      const decision = await approvalPromise;
      if (!mountedRef.current) return;

      const elapsedMs = Date.now() - startedAt;
      if (decision === 'allow') {
        let outputPayload: Record<string, unknown> = { applied: true };
        let resultSummary = `${proposal.toolName} 실행 완료`;

        if (proposal.toolName === 'apply_stream_policy') {
          const current = streamConfigStore.getValue();
          const nextWindow =
            typeof proposal.args.chunkWindowMs === 'number'
              ? proposal.args.chunkWindowMs
              : current.chunkWindowMs;
          const nextReveal =
            proposal.args.revealMode === 'instant' ||
            proposal.args.revealMode === 'typing'
              ? proposal.args.revealMode
              : revealModeStore.getValue();

          streamConfigStore.setValue({
            ...current,
            chunkWindowMs: nextWindow,
          });
          revealModeStore.setValue(nextReveal);
          outputPayload = {
            applied: true,
            chunkWindowMs: nextWindow,
            revealMode: nextReveal,
          };
          resultSummary = `적용 완료: chunkWindowMs=${nextWindow}ms, reveal=${nextReveal}`;
        } else if (proposal.toolName === 'toggle_fault_resilience_profile') {
          const currentFault = faultConfigStore.getValue();
          const currentStream = streamConfigStore.getValue();
          const injectGap = Boolean(proposal.args.injectGap);
          const injectDuplicate = Boolean(proposal.args.injectDuplicate);
          const reconnectDelayMs =
            typeof proposal.args.reconnectDelayMs === 'number'
              ? proposal.args.reconnectDelayMs
              : currentStream.reconnectDelayMs;

          faultConfigStore.setValue({
            ...currentFault,
            injectGap,
            injectDuplicate,
          });
          streamConfigStore.setValue({
            ...currentStream,
            reconnectDelayMs,
          });
          outputPayload = { injectGap, injectDuplicate, reconnectDelayMs };
          resultSummary = `복원 프로필 활성: gap=${injectGap}, dup=${injectDuplicate}, reconnect=${reconnectDelayMs}ms`;
        } else if (proposal.toolName === 'enable_at_rest_encryption') {
          const currentStream = streamConfigStore.getValue();
          streamConfigStore.setValue({
            ...currentStream,
            encryptionEnabled: true,
          });
          outputPayload = {
            encryptionEnabled: true,
            algorithm: proposal.args.algorithm,
          };
          resultSummary = `로컬 AES-GCM-256 non-extractable 키 바인딩 완료`;
        } else if (proposal.toolName === 'purge_unsealed_cache') {
          const currentStream = streamConfigStore.getValue();
          const purgedHotBytes = currentStream.purgedHotBytes + 4096;
          streamConfigStore.setValue({
            ...currentStream,
            purgedHotBytes,
          });
          outputPayload = { purgedHotBytes, reclaimedBytes: 4096 };
          resultSummary = `미봉인 핫 청크 4,096B 정리 완료 (누적 ${purgedHotBytes}B)`;
        }

        const result = createToolCallSuccess(outputPayload, {
          toolCallId: proposal.callId,
        });
        observationSink({
          type: 'completed',
          toolCallId: proposal.callId,
          name: proposal.toolName,
          request,
          context: {
            source: 'local',
            mode: 'agent',
            sessionId: 'chunk-stream-chat-session',
          },
          timestamp: Date.now(),
          durationMs: elapsedMs,
          result,
          provenance: createToolExecutionProvenance({
            ownerId: 'chunk-stream-chat',
            state: 'completed',
            usedOutputBytes: measureToolOutputBytes(result),
            elapsedMs,
          }),
        });

        messagesStore.setValue(
          updateToolCardStatus(messagesStore.getValue(), proposal.callId, {
            status: 'completed',
            elapsedMs,
            resultSummary,
          })
        );
        pushTrace(
          'approveToolCall',
          'allowed',
          'TOOL_APPROVED',
          `${proposal.toolName}: ${resultSummary}`
        );
      } else {
        const deniedResult = createToolCallError(
          'User denied policy mutation.',
          {
            code: TOOL_CALL_ERROR_CODES.CANCELLED,
            toolCallId: proposal.callId,
          }
        );
        observationSink({
          type: 'failed',
          toolCallId: proposal.callId,
          name: proposal.toolName,
          request,
          context: {
            source: 'local',
            mode: 'agent',
            sessionId: 'chunk-stream-chat-session',
          },
          timestamp: Date.now(),
          durationMs: elapsedMs,
          result: deniedResult,
          provenance: createToolExecutionProvenance({
            ownerId: 'chunk-stream-chat',
            state: 'failed',
            usedOutputBytes: measureToolOutputBytes(deniedResult),
            elapsedMs,
          }),
        });
        messagesStore.setValue(
          updateToolCardStatus(messagesStore.getValue(), proposal.callId, {
            status: 'denied',
            elapsedMs,
            resultSummary: '사용자가 도구 실행 승인을 거절했습니다.',
          })
        );
        pushTrace(
          'denyToolCall',
          'blocked',
          'TOOL_DENIED',
          `${proposal.toolName} 사용자 승인 거절 (${proposal.riskLevel.toUpperCase()})`
        );
      }
    },
    [
      approvalQueue,
      faultConfigStore,
      messagesStore,
      observationSink,
      pushTrace,
      revealModeStore,
      streamConfigStore,
    ]
  );

  const runStreamFromSequence = useCallback(
    async (params: {
      assistantId: string;
      messageId: string;
      prompt: string;
      turnSeed: number;
      fromSequence: number;
      generation: number;
    }) => {
      const {
        assistantId,
        messageId,
        prompt,
        turnSeed,
        fromSequence,
        generation,
      } = params;
      const transport = getActiveTransport();
      const abortController = new AbortController();
      activeAbortRef.current = abortController;

      const existingMsg = messagesStore
        .getValue()
        .find(
          (m): m is AssistantChatMessage =>
            m.id === assistantId && m.role === 'assistant'
        );

      const typewriter = new GraphemeTypewriter({
        baseRate: 48,
        maxLagMs: 240,
        finishMs: 160,
      });
      if (existingMsg && existingMsg.receivedText.length > 0) {
        typewriter.update(existingMsg.receivedText, { instant: true });
      }
      typewriterRef.current = typewriter;

      let streamCompleted = false;

      const pumpDisplay = () => {
        if (!mountedRef.current || generationRef.current !== generation) {
          typewriterRafRef.current = null;
          return;
        }
        const instant = revealModeStore.getValue() === 'instant';
        const displayed = instant ? typewriter.flush() : typewriter.tick();
        messagesStore.setValue(
          updateDisplayedText(
            messagesStore.getValue(),
            assistantId,
            displayed,
            typewriter.backlog,
            typewriter.paceRate
          )
        );
        scrollViewportToBottom();

        if (!streamCompleted || typewriter.backlog > 0) {
          typewriterRafRef.current = requestAnimationFrame(pumpDisplay);
        } else {
          typewriterRafRef.current = null;
        }
      };

      cancelTypewriterRaf();
      if (revealModeStore.getValue() === 'typing') {
        typewriterRafRef.current = requestAnimationFrame(pumpDisplay);
      }

      connectionStateStore.setValue('streaming');

      try {
        for await (const evt of transport.streamReply({
          messageId,
          prompt,
          turnSeed,
          fromSequence,
          chunkWindowMs: streamConfigStore.getValue().chunkWindowMs,
          faults: faultConfigStore.getValue(),
          signal: abortController.signal,
        })) {
          if (!mountedRef.current || generationRef.current !== generation) {
            return;
          }

          if (evt.type === 'fault-note') {
            messagesStore.setValue(
              appendTimelineMark(messagesStore.getValue(), assistantId, {
                id: `mark-fault-${evt.sequence}-${Date.now()}`,
                type: 'fault',
                seq: evt.sequence,
                label: evt.label,
              })
            );
            pushTrace('streamReply', 'allowed', 'FAULT_RECOVERED', evt.label);
            continue;
          }

          if (evt.type === 'tool-proposal') {
            messagesStore.setValue(
              appendTimelineMark(messagesStore.getValue(), assistantId, {
                id: `mark-tool-${evt.proposal.callId}`,
                type: 'tool',
                seq: evt.proposal.atSequence,
                label: evt.proposal.title,
              })
            );
            void handleProposedTool(
              assistantId,
              evt.proposal,
              abortController.signal
            );
            continue;
          }

          if (evt.type === 'chunk') {
            const applied = applyStreamChunk(
              messagesStore.getValue(),
              assistantId,
              {
                sequence: evt.sequence,
                text: evt.text,
                origin: evt.origin,
              }
            );
            messagesStore.setValue(applied.messages);

            if (applied.duplicate) {
              pushTrace(
                'streamReply',
                'blocked',
                'DUPLICATE_CHUNK_IGNORED',
                `seq=${evt.sequence} 중복 수신 무시`
              );
              continue;
            }

            const updated = applied.messages.find(
              (m): m is AssistantChatMessage =>
                m.id === assistantId && m.role === 'assistant'
            );
            if (updated) {
              const instant = revealModeStore.getValue() === 'instant';
              typewriter.update(updated.receivedText, { instant });
              if (instant) {
                messagesStore.setValue(
                  updateDisplayedText(
                    messagesStore.getValue(),
                    assistantId,
                    typewriter.text,
                    0,
                    typewriter.paceRate
                  )
                );
                scrollViewportToBottom();
              }
            }
            continue;
          }

          if (evt.type === 'sealed') {
            streamCompleted = true;
            cancelTypewriterRaf();
            typewriter.update(evt.fullText, { complete: true, instant: true });

            messagesStore.setValue(
              sealAssistantMessage(messagesStore.getValue(), assistantId, {
                status: 'complete',
                fullText: evt.fullText,
                textSha256: evt.textSha256,
              })
            );
            connectionStateStore.setValue('complete');
            activeAssistantIdStore.setValue(null);
            activeAbortRef.current = null;
            scrollViewportToBottom();
            pushTrace(
              'streamReply',
              'allowed',
              'REPLY_SEALED',
              `응답 봉인 완료 (${computeSimpleDigest(evt.fullText)})`
            );
          }
        }
      } catch (error) {
        cancelTypewriterRaf();
        if (abortController.signal.aborted) {
          return;
        }
        const message =
          error instanceof Error
            ? error.message
            : '스트림 연결이 끊어졌습니다.';
        messagesStore.setValue(
          sealAssistantMessage(messagesStore.getValue(), assistantId, {
            status: 'failed',
            errorMessage: message,
          })
        );
        connectionStateStore.setValue('failed');
        activeAssistantIdStore.setValue(null);
        pushTrace('streamReply', 'blocked', 'STREAM_ERROR', message);
      }
    },
    [
      activeAssistantIdStore,
      cancelTypewriterRaf,
      connectionStateStore,
      faultConfigStore,
      getActiveTransport,
      handleProposedTool,
      messagesStore,
      pushTrace,
      revealModeStore,
      scrollViewportToBottom,
      streamConfigStore,
    ]
  );

  // Guard (Priority 100): Prevent empty prompts and concurrent duplicate sends
  useChunkChatActionGuard(
    'sendPrompt',
    useCallback(
      (payload, controller) => {
        const prompt = (payload.prompt ?? draftTextStore.getValue()).trim();
        if (!prompt) {
          pushTrace(
            'sendPrompt',
            'blocked',
            'EMPTY_PROMPT',
            '빈 메시지 전송 차단'
          );
          controller.abort('EMPTY_PROMPT');
          return;
        }

        const state = connectionStateStore.getValue();
        if (
          activeAssistantIdStore.getValue() !== null &&
          (state === 'optimistic' ||
            state === 'connecting' ||
            state === 'streaming' ||
            state === 'reconnecting')
        ) {
          pushTrace(
            'sendPrompt',
            'blocked',
            'STREAM_IN_FLIGHT',
            '이전 응답 스트리밍 중 중복 전송 차단'
          );
          controller.abort('STREAM_IN_FLIGHT');
        }
      },
      [activeAssistantIdStore, connectionStateStore, draftTextStore, pushTrace]
    )
  );

  useChunkChatActionGuard(
    'triggerDisconnectResume',
    useCallback(
      (_payload, controller) => {
        const state = connectionStateStore.getValue();
        if (
          activeAssistantIdStore.getValue() === null ||
          state !== 'streaming'
        ) {
          pushTrace(
            'triggerDisconnectResume',
            'blocked',
            'NO_ACTIVE_STREAM',
            '활성 스트림이 없어 끊김 시뮬레이션을 건너뜁니다.'
          );
          controller.abort('NO_ACTIVE_STREAM');
        }
      },
      [activeAssistantIdStore, connectionStateStore, pushTrace]
    )
  );

  useChunkChatActionGuard(
    'regenerateLastReply',
    useCallback(
      (_payload, controller) => {
        if (activeAssistantIdStore.getValue() !== null) {
          pushTrace(
            'regenerateLastReply',
            'blocked',
            'STREAM_IN_FLIGHT',
            '스트리밍 중에는 재생성을 시작할 수 없습니다.'
          );
          controller.abort('STREAM_IN_FLIGHT');
          return;
        }
        const hasUser = messagesStore.getValue().some((m) => m.role === 'user');
        if (!hasUser) {
          pushTrace(
            'regenerateLastReply',
            'blocked',
            'NO_USER_PROMPT',
            '재생성할 이전 사용자 프롬프트가 없습니다.'
          );
          controller.abort('NO_USER_PROMPT');
        }
      },
      [activeAssistantIdStore, messagesStore, pushTrace]
    )
  );

  // Command (Priority 50): Optimistic send + server handshake + stream
  useChunkChatCommandHandler(
    'sendPrompt',
    useCallback(
      async (payload) => {
        const prompt = (payload.prompt ?? draftTextStore.getValue()).trim();
        if (!prompt) return;

        generationRef.current += 1;
        const generation = generationRef.current;
        turnCounterRef.current += 1;
        const turnSeed = turnCounterRef.current;

        const { userMessage, assistantMessage } = createOptimisticTurn(
          prompt,
          turnSeed
        );

        // 1) Optimistic UI commit (immediate user bubble + pending assistant shell)
        messagesStore.setValue([
          ...messagesStore.getValue(),
          userMessage,
          assistantMessage,
        ]);
        draftTextStore.setValue('');
        activePromptRef.current = prompt;
        activeTurnSeedRef.current = turnSeed;
        activeAssistantIdStore.setValue(assistantMessage.id);
        connectionStateStore.setValue('optimistic');
        autoScrollPinnedStore.setValue(true);
        pushTrace(
          'sendPrompt',
          'allowed',
          'OPTIMISTIC_COMMIT',
          `즉시 낙관적 턴 반영 (${userMessage.id})`
        );
        requestAnimationFrame(() => scrollViewportToBottom());

        const config = streamConfigStore.getValue();

        // Optional simulated failure before server confirm -> enables Rollback / Retry UI
        if (config.failNextSend) {
          streamConfigStore.setValue({ ...config, failNextSend: false });
          await new Promise((resolve) => setTimeout(resolve, 180));
          if (!mountedRef.current || generationRef.current !== generation) {
            return;
          }
          messagesStore.setValue(
            markTurnFailed(
              messagesStore.getValue(),
              userMessage.id,
              assistantMessage.id,
              '모의 전송 실패 (낙관적 롤백 또는 재시도 가능)'
            )
          );
          connectionStateStore.setValue('failed');
          activeAssistantIdStore.setValue(null);
          pushTrace(
            'sendPrompt',
            'blocked',
            'OPTIMISTIC_SEND_FAILED',
            '전송 실패 → Rollback 또는 Retry 대기'
          );
          return;
        }

        const transport = getActiveTransport();
        connectionStateStore.setValue('connecting');

        try {
          const convId = await transport.ensureConversation(
            config.chunkWindowMs
          );
          if (!mountedRef.current || generationRef.current !== generation) {
            return;
          }

          const { messageId } = await transport.sendUserMessage({
            conversationId: convId,
            prompt,
            turnSeed,
            chunkWindowMs: config.chunkWindowMs,
          });
          if (!mountedRef.current || generationRef.current !== generation) {
            return;
          }

          activeMessageIdRef.current = messageId;
          messagesStore.setValue(
            confirmOptimisticTurn(
              messagesStore.getValue(),
              userMessage.id,
              assistantMessage.id,
              messageId
            )
          );

          await runStreamFromSequence({
            assistantId: assistantMessage.id,
            messageId,
            prompt,
            turnSeed,
            fromSequence: 0,
            generation,
          });
        } catch (error) {
          if (!mountedRef.current || generationRef.current !== generation) {
            return;
          }
          const message =
            error instanceof Error
              ? error.message
              : '서버 전송 중 오류가 발생했습니다.';
          messagesStore.setValue(
            markTurnFailed(
              messagesStore.getValue(),
              userMessage.id,
              assistantMessage.id,
              message
            )
          );
          connectionStateStore.setValue('failed');
          activeAssistantIdStore.setValue(null);
          pushTrace('sendPrompt', 'blocked', 'SERVER_SEND_ERROR', message);
        }
      },
      [
        activeAssistantIdStore,
        autoScrollPinnedStore,
        connectionStateStore,
        draftTextStore,
        getActiveTransport,
        messagesStore,
        pushTrace,
        runStreamFromSequence,
        scrollViewportToBottom,
        streamConfigStore,
      ]
    )
  );

  useChunkChatCommandHandler(
    'rollbackFailedTurn',
    useCallback(
      (payload) => {
        messagesStore.setValue(
          rollbackFailedTurn(messagesStore.getValue(), payload.userId)
        );
        connectionStateStore.setValue('idle');
        pushTrace(
          'rollbackFailedTurn',
          'allowed',
          'OPTIMISTIC_ROLLBACK',
          `실패한 턴(${payload.userId}) 롤백 제거`
        );
      },
      [connectionStateStore, messagesStore, pushTrace]
    )
  );

  useChunkChatCommandHandler(
    'retryFailedTurn',
    useCallback(
      (payload) => {
        const failedUser = messagesStore
          .getValue()
          .find((m) => m.id === payload.userId && m.role === 'user');
        if (failedUser?.role !== 'user') return;
        const prompt = failedUser.text;
        messagesStore.setValue(
          rollbackFailedTurn(messagesStore.getValue(), payload.userId)
        );
        connectionStateStore.setValue('idle');
        activeAssistantIdStore.setValue(null);
        pushTrace(
          'retryFailedTurn',
          'allowed',
          'OPTIMISTIC_RETRY',
          '실패한 턴 롤백 후 즉시 재전송'
        );
        dispatchBusiness('sendPrompt', { prompt });
      },
      [
        activeAssistantIdStore,
        connectionStateStore,
        dispatchBusiness,
        messagesStore,
        pushTrace,
      ]
    )
  );

  useChunkChatCommandHandler(
    'triggerDisconnectResume',
    useCallback(() => {
      const assistantId = activeAssistantIdStore.getValue();
      if (!assistantId) return;

      const assistant = messagesStore
        .getValue()
        .find(
          (m): m is AssistantChatMessage =>
            m.id === assistantId && m.role === 'assistant'
        );
      if (!assistant) return;

      const resumeSeq = assistant.nextSequence;
      const generation = generationRef.current;

      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
      cancelTypewriterRaf();
      clearReconnectTimer();

      messagesStore.setValue(
        appendTimelineMark(
          messagesStore.getValue(),
          assistantId,
          {
            id: `mark-disc-${Date.now()}`,
            type: 'disconnect',
            seq: resumeSeq,
            label: `연결 끊김 @ seq ${resumeSeq}`,
          },
          { nextStatus: 'reconnecting', incrementReconnect: true }
        )
      );
      connectionStateStore.setValue('reconnecting');
      pushTrace(
        'triggerDisconnectResume',
        'blocked',
        'STREAM_DISCONNECTED',
        `seq=${resumeSeq}에서 연결 끊김 (Last-Event-ID 재개 준비)`
      );

      const delay =
        reconnectDelayOverrideMs ??
        streamConfigStore.getValue().reconnectDelayMs;

      reconnectTimerRef.current = setTimeout(() => {
        if (!mountedRef.current || generationRef.current !== generation) {
          return;
        }
        messagesStore.setValue(
          appendTimelineMark(
            messagesStore.getValue(),
            assistantId,
            {
              id: `mark-resume-${Date.now()}`,
              type: 'resume',
              seq: resumeSeq,
              label: `Last-Event-ID=${Math.max(0, resumeSeq - 1)} 재개 @ seq ${resumeSeq}`,
            },
            { nextStatus: 'streaming' }
          )
        );
        pushTrace(
          'triggerDisconnectResume',
          'allowed',
          'LAST_EVENT_ID_RESUME',
          `seq=${resumeSeq}부터 중복·누락 없이 이어받기 시작`
        );

        void runStreamFromSequence({
          assistantId,
          messageId: assistant.serverMessageId ?? activeMessageIdRef.current,
          prompt: activePromptRef.current,
          turnSeed: activeTurnSeedRef.current,
          fromSequence: resumeSeq,
          generation,
        });
      }, delay);
    }, [
      activeAssistantIdStore,
      cancelTypewriterRaf,
      clearReconnectTimer,
      connectionStateStore,
      messagesStore,
      pushTrace,
      reconnectDelayOverrideMs,
      runStreamFromSequence,
      streamConfigStore,
    ])
  );

  useChunkChatCommandHandler(
    'stopStreaming',
    useCallback(async () => {
      const assistantId = activeAssistantIdStore.getValue();
      generationRef.current += 1;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
      cancelTypewriterRaf();
      clearReconnectTimer();

      if (assistantId) {
        const msg = messagesStore
          .getValue()
          .find(
            (m): m is AssistantChatMessage =>
              m.id === assistantId && m.role === 'assistant'
          );
        if (msg?.serverMessageId) {
          void getActiveTransport()
            .stopReply(msg.serverMessageId)
            .catch(() => {});
        }
        typewriterRef.current?.flush();
        messagesStore.setValue(
          sealAssistantMessage(messagesStore.getValue(), assistantId, {
            status: 'stopped',
          })
        );
      }

      activeAssistantIdStore.setValue(null);
      connectionStateStore.setValue('complete');
      pushTrace('stopStreaming', 'allowed', 'STREAM_STOPPED', '사용자 중지');
    }, [
      activeAssistantIdStore,
      cancelTypewriterRaf,
      clearReconnectTimer,
      connectionStateStore,
      getActiveTransport,
      messagesStore,
      pushTrace,
    ])
  );

  useChunkChatCommandHandler(
    'regenerateLastReply',
    useCallback(() => {
      const users = messagesStore.getValue().filter((m) => m.role === 'user');
      const lastUser = users[users.length - 1];
      if (!lastUser) return;
      pushTrace(
        'regenerateLastReply',
        'allowed',
        'REGENERATE_DISPATCHED',
        `"${lastUser.text.slice(0, 28)}" 재생성`
      );
      dispatchBusiness('sendPrompt', { prompt: lastUser.text });
    }, [dispatchBusiness, messagesStore, pushTrace])
  );

  useChunkChatCommandHandler(
    'approveToolCall',
    useCallback(
      (payload) => {
        const id =
          payload.approvalId ??
          approvalQueue.store
            .getSnapshot()
            .find((a) => a.toolCallId === payload.callId)?.id;
        if (id) {
          approvalQueue.resolve(id, 'allow');
        }
      },
      [approvalQueue]
    )
  );

  useChunkChatCommandHandler(
    'denyToolCall',
    useCallback(
      (payload) => {
        const id =
          payload.approvalId ??
          approvalQueue.store
            .getSnapshot()
            .find((a) => a.toolCallId === payload.callId)?.id;
        if (id) {
          approvalQueue.resolve(id, 'deny');
        }
      },
      [approvalQueue]
    )
  );

  useChunkChatCommandHandler(
    'approveAllToolCalls',
    useCallback(
      (payload) => {
        const target = messagesStore
          .getValue()
          .find(
            (m): m is AssistantChatMessage =>
              m.id === payload.assistantId && m.role === 'assistant'
          );
        if (!target) return;
        for (const card of target.toolCards) {
          if (card.status !== 'pending-approval') continue;
          const id =
            card.approvalId ??
            approvalQueue.store
              .getSnapshot()
              .find((a) => a.toolCallId === card.callId)?.id;
          if (id) {
            approvalQueue.resolve(id, 'allow');
          }
        }
      },
      [approvalQueue, messagesStore]
    )
  );

  useChunkChatCommandHandler(
    'denyAllToolCalls',
    useCallback(
      (payload) => {
        const target = messagesStore
          .getValue()
          .find(
            (m): m is AssistantChatMessage =>
              m.id === payload.assistantId && m.role === 'assistant'
          );
        if (!target) return;
        for (const card of target.toolCards) {
          if (card.status !== 'pending-approval') continue;
          const id =
            card.approvalId ??
            approvalQueue.store
              .getSnapshot()
              .find((a) => a.toolCallId === card.callId)?.id;
          if (id) {
            approvalQueue.resolve(id, 'deny');
          }
        }
      },
      [approvalQueue, messagesStore]
    )
  );

  useChunkChatCommandHandler(
    'updateStreamConfig',
    useCallback(
      (payload) => {
        streamConfigStore.setValue({
          ...streamConfigStore.getValue(),
          ...payload,
        });
      },
      [streamConfigStore]
    )
  );

  useChunkChatCommandHandler(
    'updateFaultConfig',
    useCallback(
      (payload) => {
        faultConfigStore.setValue({
          ...faultConfigStore.getValue(),
          ...payload,
        });
      },
      [faultConfigStore]
    )
  );

  useChunkChatCommandHandler(
    'checkLiveServer',
    useCallback(async () => {
      liveServerStatusStore.setValue({
        ...liveServerStatusStore.getValue(),
        checking: true,
      });
      const result = await httpTransport.checkHealth();
      if (!mountedRef.current) return;
      liveServerStatusStore.setValue({
        ...liveServerStatusStore.getValue(),
        checking: false,
        reachable: result.ok,
        lastCheckedAt: Date.now(),
        note: result.detail,
      });
      pushTrace(
        'checkLiveServer',
        result.ok ? 'allowed' : 'blocked',
        result.ok ? 'LIVE_SERVER_READY' : 'LIVE_SERVER_UNREACHABLE',
        result.detail
      );
    }, [httpTransport, liveServerStatusStore, pushTrace])
  );

  useChunkChatCommandHandler(
    'switchTransportMode',
    useCallback(
      (payload) => {
        transportModeStore.setValue(payload.mode);
        if (payload.mode === 'live-http') {
          dispatchBusiness('checkLiveServer', undefined);
        }
      },
      [dispatchBusiness, transportModeStore]
    )
  );

  useChunkChatCommandHandler(
    'clearConversation',
    useCallback(() => {
      generationRef.current += 1;
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
      cancelTypewriterRaf();
      clearReconnectTimer();
      approvalQueue.denyAll();
      typewriterRef.current = null;

      messagesStore.setValue([]);
      draftTextStore.setValue('');
      activeAssistantIdStore.setValue(null);
      connectionStateStore.setValue('idle');
      faultConfigStore.setValue(INITIAL_FAULT_CONFIG);
      streamConfigStore.setValue(INITIAL_STREAM_CONFIG);
      guardTraceStore.setValue([]);
      toolObservationsStore.setValue([]);
      autoScrollPinnedStore.setValue(true);
    }, [
      activeAssistantIdStore,
      approvalQueue,
      autoScrollPinnedStore,
      cancelTypewriterRaf,
      clearReconnectTimer,
      connectionStateStore,
      draftTextStore,
      faultConfigStore,
      guardTraceStore,
      messagesStore,
      streamConfigStore,
      toolObservationsStore,
    ])
  );

  useChunkChatActionObserver(
    'sendPrompt',
    useCallback(() => {
      // Non-blocking audit hook after sendPrompt pipeline settles
    }, [])
  );

  // Separate LayoutIntent Handlers
  useChunkChatLayoutCommandHandler(
    'setDraftText',
    useCallback(
      (payload) => {
        draftTextStore.setValue(payload.text);
      },
      [draftTextStore]
    )
  );

  useChunkChatLayoutCommandHandler(
    'setRevealMode',
    useCallback(
      (payload) => {
        revealModeStore.setValue(payload.mode);
      },
      [revealModeStore]
    )
  );

  useChunkChatLayoutCommandHandler(
    'setAutoScrollPinned',
    useCallback(
      (payload) => {
        autoScrollPinnedStore.setValue(payload.pinned);
      },
      [autoScrollPinnedStore]
    )
  );

  useChunkChatLayoutCommandHandler(
    'scrollToBottom',
    useCallback(() => {
      autoScrollPinnedStore.setValue(true);
      dispatchLayout('setAutoScrollPinned', { pinned: true });
      viewportRef.executeIfMounted((el) => {
        el.scrollTop = el.scrollHeight;
      });
    }, [autoScrollPinnedStore, dispatchLayout, viewportRef])
  );

  return <>{children}</>;
}
