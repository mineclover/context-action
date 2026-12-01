import type React from 'react';
import { useCallback } from 'react';
import { useChunkStreamChatActions } from '../actions/useChunkStreamChatActions';
import { useChunkChatRef } from '../contexts/ChunkStreamChatContexts';
import { useChunkStreamChatViewModel } from '../hooks/useChunkStreamChatViewModel';
import './chunk-stream-chat.css';

const ORIGIN_COLOR: Record<string, string> = {
  n: 'bg-indigo-500',
  s: 'bg-emerald-500',
  g: 'bg-amber-500',
  r: 'bg-rose-500',
  o: 'bg-slate-600',
};

const ORIGIN_LABEL: Record<string, string> = {
  n: '네트워크 (SSE)',
  s: '로컬 복원',
  g: 'Gap-Fill',
  r: '재요청 (Refetch)',
  o: '봉인 (Sealed)',
};

const RISK_BADGE: Record<
  'safe' | 'moderate' | 'high',
  { label: string; cls: string; borderCls: string }
> = {
  safe: {
    label: 'SAFE',
    cls: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    borderCls: 'border-emerald-200 bg-emerald-50/40',
  },
  moderate: {
    label: 'MODERATE',
    cls: 'bg-amber-100 text-amber-900 border-amber-200',
    borderCls: 'border-indigo-200 bg-indigo-50/45',
  },
  high: {
    label: 'HIGH RISK',
    cls: 'bg-rose-100 text-rose-800 border-rose-200',
    borderCls: 'border-rose-200 bg-rose-50/45',
  },
};

const QUICK_SCENARIOS = [
  {
    label: '🛡️ 다중 승인 배치 (6종 도구)',
    prompt:
      '전체 도구 6종 감사 배치(batch) 실행해서 진단·정책·복원·보안·캐시 승인 카드 한꺼번에 테스트해줘.',
  },
  {
    label: '🔐 보안·캐시 고위험 승인',
    prompt: '보안(AES-GCM 암호화) 및 핫 캐시 정리 고위험 도구 승인 테스트해줘.',
  },
  {
    label: '🧰 도구 호출 + 정책 승인',
    prompt: 'AI 도구(tool)를 호출해서 스트림 chunkWindowMs 정책을 최적화해줘.',
  },
  {
    label: '⚡ 낙관적 전송 + 스트리밍',
    prompt: 'ActionGuard와 chunk-stream Typewriter 애니메이션 연계를 설명해줘.',
  },
  {
    label: '🔌 한글·이모지 그래핌 검증',
    prompt: '한글 조합형 문자와 이모지(🧩✨🚀) 스트리밍 출력 테스트해줘.',
  },
] as const;

export function ChunkStreamChatView() {
  const vm = useChunkStreamChatViewModel();
  const actions = useChunkStreamChatActions();
  const viewportRef = useChunkChatRef('viewport');
  const composerRef = useChunkChatRef('composer');

  const handleViewportScroll = useCallback(
    (event: React.UIEvent<HTMLDivElement>) => {
      const el = event.currentTarget;
      const distanceFromBottom =
        el.scrollHeight - el.scrollTop - el.clientHeight;
      const isNearBottom = distanceFromBottom < 36;
      if (isNearBottom !== vm.autoScrollPinned) {
        void actions.setAutoScrollPinned(isNearBottom);
      }
    },
    [actions, vm.autoScrollPinned]
  );

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        void actions.sendPrompt();
      }
    },
    [actions]
  );

  const connectionBadge = (() => {
    switch (vm.connectionState) {
      case 'optimistic':
        return {
          text: '낙관적 턴 반영',
          cls: 'bg-sky-100 text-sky-800 border-sky-200',
        };
      case 'connecting':
        return {
          text: '서버 핸드셰이크 중',
          cls: 'bg-indigo-100 text-indigo-800 border-indigo-200',
        };
      case 'streaming':
        return {
          text: '스트리밍 중',
          cls: 'bg-emerald-100 text-emerald-800 border-emerald-200',
        };
      case 'reconnecting':
        return {
          text: '연결 끊김 · Last-Event-ID 재개 중',
          cls: 'bg-amber-100 text-amber-800 border-amber-200',
        };
      case 'failed':
        return {
          text: '오류 · 롤백/재시도 대기',
          cls: 'bg-rose-100 text-rose-800 border-rose-200',
        };
      case 'complete':
        return {
          text: '봉인 완료 (SEALED)',
          cls: 'bg-slate-100 text-slate-800 border-slate-200',
        };
      default:
        return {
          text: '대기 중',
          cls: 'bg-slate-100 text-slate-700 border-slate-200',
        };
    }
  })();

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-indigo-50/50 pb-24">
      <div className="container mx-auto max-w-7xl px-4 py-6 space-y-6">
        {/* Header & Transport Controls */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 md:p-6 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-md bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                  chunk-stream × Context-Action v5
                </span>
                <span
                  data-testid="connection-state-badge"
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${connectionBadge.cls}`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      vm.isStreaming
                        ? 'bg-emerald-500 animate-pulse'
                        : 'bg-current opacity-60'
                    }`}
                  />
                  {connectionBadge.text}
                </span>
              </div>
              <h1 className="text-2xl font-bold text-slate-900">
                Resilient AI Chat · 낙관적 업데이트 &amp; 청크 스트리밍 연계
              </h1>
              <p className="text-xs text-slate-600">
                낙관적 턴 반영 · <code>useActionGuard</code> 중복/빈 입력 차단 ·{' '}
                <code>Intl.Segmenter</code> 그래핌 타이핑 애니메이션 ·{' '}
                <code>Last-Event-ID</code> 재개 및{' '}
                <code>@context-action/tool-protocol</code> 승인 카드를 결합한
                통합 워크벤치입니다.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
                <button
                  type="button"
                  data-testid="mode-simulator-btn"
                  onClick={() => void actions.switchTransportMode('simulator')}
                  className={`px-2.5 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                    vm.transportMode === 'simulator'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Simulator (chat-text@v1)
                </button>
                <button
                  type="button"
                  data-testid="mode-live-btn"
                  onClick={() => void actions.switchTransportMode('live-http')}
                  className={`px-2.5 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                    vm.transportMode === 'live-http'
                      ? 'bg-white text-indigo-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Live 127.0.0.1:4180
                </button>
              </div>

              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
                <button
                  type="button"
                  data-testid="reveal-typing-btn"
                  onClick={() => void actions.setRevealMode('typing')}
                  className={`px-2.5 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                    vm.revealMode === 'typing'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  타이핑 애니메이션
                </button>
                <button
                  type="button"
                  data-testid="reveal-instant-btn"
                  onClick={() => void actions.setRevealMode('instant')}
                  className={`px-2.5 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                    vm.revealMode === 'instant'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  즉시 표시
                </button>
              </div>

              <button
                type="button"
                data-testid="clear-chat-btn"
                onClick={() => void actions.clearConversation()}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap"
              >
                대화 초기화
              </button>
            </div>
          </div>

          {/* Telemetry Summary Strip */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 pt-2 border-t border-slate-100 text-xs">
            <div className="rounded-lg bg-slate-50 px-3 py-2 border border-slate-200/70">
              <div className="text-slate-500">총 수신 청크</div>
              <div
                data-testid="summary-total-chunks"
                className="font-mono font-bold text-slate-900 text-sm tabular-nums"
              >
                {vm.summary.totalChunks}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2 border border-slate-200/70">
              <div className="text-slate-500">복구(Gap/Refetch/재개)</div>
              <div
                data-testid="summary-recovered"
                className="font-mono font-bold text-amber-700 text-sm tabular-nums"
              >
                {vm.summary.recoveredChunks} · 재개 {vm.summary.reconnectCount}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2 border border-slate-200/70">
              <div className="text-slate-500">중복 무시</div>
              <div
                data-testid="summary-duplicates"
                className="font-mono font-bold text-indigo-700 text-sm tabular-nums"
              >
                {vm.summary.ignoredDuplicates}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2 border border-slate-200/70">
              <div className="text-slate-500">봉인 / 암호화</div>
              <div
                data-testid="summary-sealed"
                className="font-mono font-bold text-emerald-700 text-sm tabular-nums"
              >
                {vm.summary.sealedCount}
                <span className="ml-1.5 text-[11px] font-normal text-slate-600">
                  ({vm.streamConfig.encryptionEnabled ? 'AES-GCM ON' : '평문'})
                </span>
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2 border border-slate-200/70 col-span-2 md:col-span-1">
              <div className="text-slate-500">
                chunkWindow · 도구 승인(대기/완료/거절)
              </div>
              <div className="flex items-center gap-2">
                <span
                  data-testid="summary-window-ms"
                  className="font-mono font-bold text-slate-900 text-sm tabular-nums"
                >
                  {vm.streamConfig.chunkWindowMs}ms
                </span>
                <span
                  data-testid="summary-tool-counts"
                  className="text-[11px] font-mono text-indigo-700"
                >
                  ({vm.summary.pendingApprovals}/{vm.summary.completedTools}/
                  {vm.summary.deniedTools})
                </span>
              </div>
            </div>
          </div>

          {vm.transportMode === 'live-http' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs text-indigo-900">
              <span>
                <strong>Live Server ({vm.liveServerStatus.baseUrl}):</strong>{' '}
                {vm.liveServerStatus.note}
              </span>
              <button
                type="button"
                onClick={() => void actions.checkLiveServer()}
                className="px-2.5 py-1 rounded bg-white border border-indigo-200 font-medium hover:bg-indigo-100 whitespace-nowrap"
              >
                {vm.liveServerStatus.checking ? '확인 중...' : '연결 재확인'}
              </button>
            </div>
          )}
        </section>

        {/* Quick Scenario Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500 mr-1">
            빠른 시나리오:
          </span>
          {QUICK_SCENARIOS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={vm.isStreaming}
              onClick={() => void actions.sendPrompt(preset.prompt)}
              className="px-3 py-1.5 rounded-full bg-white border border-slate-200 hover:border-indigo-300 hover:text-indigo-700 disabled:opacity-50 text-xs font-medium text-slate-700 shadow-2xs transition-colors"
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Main 2-Column Workspace */}
        <div className="grid lg:grid-cols-[1.65fr_1fr] gap-6 items-start">
          {/* Left: Optimistic + Streaming Chat Viewport & Composer */}
          <section className="bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden">
            <div className="relative">
              <div
                ref={viewportRef.setRef}
                data-testid="chat-viewport"
                onScroll={handleViewportScroll}
                className="h-[460px] overflow-y-auto p-5 space-y-4 bg-slate-50/40"
              >
                {vm.messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center px-6 space-y-2 text-slate-500">
                    <div className="text-3xl">💬</div>
                    <p className="text-sm font-medium text-slate-700">
                      프롬프트를 입력하거나 상단 빠른 시나리오를 실행해 보세요.
                    </p>
                    <p className="text-xs text-slate-500 max-w-md leading-relaxed">
                      메시지 전송 즉시 낙관적 UI가 반영되며, 스트리밍 중{' '}
                      <strong>3초 연결 끊기</strong>·
                      <strong>중복/유실/손상 주입</strong>·
                      <strong>도구 승인 카드</strong>를 바로 테스트할 수
                      있습니다.
                    </p>
                  </div>
                ) : (
                  vm.messages.map((msg) => {
                    if (msg.role === 'user') {
                      return (
                        <div
                          key={msg.id}
                          data-testid={`user-msg-${msg.id}`}
                          className="cs-bubble-enter flex justify-end"
                        >
                          <div
                            className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm shadow-2xs ${
                              msg.status === 'failed'
                                ? 'bg-rose-600 text-white'
                                : msg.status === 'optimistic'
                                  ? 'cs-optimistic-shimmer bg-indigo-500 text-white'
                                  : 'bg-indigo-600 text-white'
                            }`}
                          >
                            <div className="whitespace-pre-wrap break-words leading-relaxed">
                              {msg.text}
                            </div>
                            <div className="mt-1.5 flex items-center justify-end gap-2 text-[11px] opacity-90">
                              <span>
                                {msg.status === 'optimistic'
                                  ? '⏳ 낙관적 반영 중'
                                  : msg.status === 'failed'
                                    ? '⚠️ 전송 실패'
                                    : '✓ 확정됨'}
                              </span>
                              {msg.status === 'failed' && (
                                <>
                                  <button
                                    type="button"
                                    data-testid="retry-turn-btn"
                                    onClick={() =>
                                      void actions.retryFailedTurn(msg.id)
                                    }
                                    className="px-2 py-0.5 rounded bg-white text-rose-700 font-semibold hover:bg-rose-50"
                                  >
                                    재시도
                                  </button>
                                  <button
                                    type="button"
                                    data-testid="rollback-turn-btn"
                                    onClick={() =>
                                      void actions.rollbackFailedTurn(msg.id)
                                    }
                                    className="px-2 py-0.5 rounded bg-rose-800/80 text-white hover:bg-rose-900"
                                  >
                                    롤백
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <article
                        key={msg.id}
                        data-testid={`assistant-msg-${msg.id}`}
                        className="cs-bubble-enter rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900">
                              🤖 Chunk-Stream Assistant
                            </span>
                            <span
                              data-testid={`assistant-status-${msg.id}`}
                              className={`px-2 py-0.5 rounded-full font-medium text-[11px] ${
                                msg.status === 'complete'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : msg.status === 'reconnecting'
                                    ? 'bg-amber-100 text-amber-800'
                                    : msg.status === 'failed'
                                      ? 'bg-rose-100 text-rose-800'
                                      : msg.status === 'stopped'
                                        ? 'bg-slate-200 text-slate-700'
                                        : 'bg-indigo-100 text-indigo-800'
                              }`}
                            >
                              {msg.status === 'pending'
                                ? '응답 준비 중'
                                : msg.status === 'streaming'
                                  ? '스트리밍'
                                  : msg.status === 'reconnecting'
                                    ? '재연결 중...'
                                    : msg.status === 'complete'
                                      ? 'SEALED'
                                      : msg.status === 'stopped'
                                        ? '중지됨'
                                        : '실패'}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 whitespace-nowrap">
                            seq {msg.nextSequence} · {msg.paceGraphemesPerSec}{' '}
                            g/s
                            {msg.backlogGraphemes > 0
                              ? ` · backlog ${msg.backlogGraphemes}`
                              : ''}
                          </div>
                        </div>

                        {/* Message Body + Caret */}
                        <div
                          data-testid={`assistant-text-${msg.id}`}
                          className="text-sm text-slate-800 whitespace-pre-wrap break-words leading-relaxed min-h-[1.5rem]"
                        >
                          {msg.status === 'pending' &&
                          msg.displayedText.length === 0 ? (
                            <span className="text-slate-400 italic">
                              첫 번째 청크를 기다리는 중...
                            </span>
                          ) : (
                            <>
                              {msg.displayedText}
                              {(msg.status === 'streaming' ||
                                msg.status === 'reconnecting') && (
                                <span
                                  aria-hidden="true"
                                  className="cs-stream-caret"
                                />
                              )}
                            </>
                          )}
                        </div>

                        {msg.errorMessage && (
                          <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
                            {msg.errorMessage}
                          </div>
                        )}

                        {/* Inline Tool-Calling Cards */}
                        {msg.toolCards.length > 0 && (
                          <div className="space-y-2">
                            {(() => {
                              const pendingCards = msg.toolCards.filter(
                                (c) => c.status === 'pending-approval'
                              );
                              if (pendingCards.length < 2) return null;
                              return (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs">
                                  <span className="font-semibold text-indigo-950">
                                    승인 대기 중인 도구 {pendingCards.length}건
                                  </span>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      data-testid="approve-all-tools-btn"
                                      onClick={() =>
                                        void actions.approveAllToolCalls(msg.id)
                                      }
                                      className="px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white font-medium"
                                    >
                                      전체 승인 ({pendingCards.length})
                                    </button>
                                    <button
                                      type="button"
                                      data-testid="deny-all-tools-btn"
                                      onClick={() =>
                                        void actions.denyAllToolCalls(msg.id)
                                      }
                                      className="px-2.5 py-1 rounded-md bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-medium"
                                    >
                                      전체 거절 ({pendingCards.length})
                                    </button>
                                  </div>
                                </div>
                              );
                            })()}

                            {msg.toolCards.map((card) => {
                              const risk = RISK_BADGE[card.riskLevel];
                              return (
                                <div
                                  key={card.callId}
                                  data-testid={`tool-card-${card.toolName}`}
                                  className={`rounded-xl border p-3 text-xs space-y-2 ${risk.borderCls}`}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-950">
                                      <span>🧰 {card.title}</span>
                                      <code className="text-[11px] font-mono text-slate-600">
                                        {card.toolName}
                                      </code>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                      <span
                                        className={`px-1.5 py-0.5 rounded border text-[10px] font-bold tracking-wide ${risk.cls}`}
                                      >
                                        {risk.label}
                                      </span>
                                      <span className="px-1.5 py-0.5 rounded bg-white/80 border border-slate-200 text-[10px] font-mono text-slate-600">
                                        {card.category}
                                      </span>
                                      <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-mono text-slate-800">
                                        {card.status}
                                      </span>
                                    </div>
                                  </div>
                                  <p className="text-slate-600">
                                    {card.description}
                                  </p>
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                    <span className="px-2 py-0.5 rounded bg-white/90 border border-slate-200 text-slate-700 font-medium">
                                      영향: {card.impactSummary}
                                    </span>
                                    {Object.entries(card.args).map(([k, v]) => (
                                      <code
                                        key={k}
                                        className="px-1.5 py-0.5 rounded bg-slate-900/5 border border-slate-200/80 font-mono text-[10px] text-slate-700"
                                      >
                                        {k}: {JSON.stringify(v)}
                                      </code>
                                    ))}
                                  </div>
                                  {card.resultSummary && (
                                    <div
                                      className={`font-mono text-[11px] bg-white rounded px-2 py-1 border ${
                                        card.status === 'denied'
                                          ? 'text-rose-800 border-rose-200'
                                          : 'text-emerald-800 border-emerald-200'
                                      }`}
                                    >
                                      {card.resultSummary}
                                      {typeof card.elapsedMs === 'number'
                                        ? ` (${card.elapsedMs}ms)`
                                        : ''}
                                    </div>
                                  )}
                                  {card.status === 'pending-approval' && (
                                    <div className="flex items-center gap-2 pt-1">
                                      <button
                                        type="button"
                                        data-testid={`approve-tool-${card.toolName}`}
                                        onClick={() =>
                                          void actions.approveToolCall(
                                            card.callId,
                                            card.approvalId
                                          )
                                        }
                                        className="px-3 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white font-medium"
                                      >
                                        승인 &amp; 적용
                                      </button>
                                      <button
                                        type="button"
                                        data-testid={`deny-tool-${card.toolName}`}
                                        onClick={() =>
                                          void actions.denyToolCall(
                                            card.callId,
                                            card.approvalId
                                          )
                                        }
                                        className="px-3 py-1 rounded-md bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-medium"
                                      >
                                        거절
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Chunk-Origin Stream River + Timeline Marks */}
                        {(msg.origins.length > 0 || msg.marks.length > 0) && (
                          <div className="pt-2 border-t border-slate-100 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                              <span className="font-medium text-slate-700">
                                Stream River ({msg.origins.length} chunks)
                              </span>
                              <span className="font-mono">
                                net:{msg.counts.network} · gap:
                                {msg.counts.gapFilled} · refetch:
                                {msg.counts.refetched} · dup:
                                {msg.counts.duplicates}
                                {msg.textSha256 ? ` · ${msg.textSha256}` : ''}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {Array.from(msg.origins).map((code, idx) => (
                                <span
                                  key={`${msg.id}-chunk-${idx}`}
                                  title={`#${idx} ${ORIGIN_LABEL[code] ?? code}`}
                                  className={`cs-river-bar inline-block h-3.5 w-3 rounded-xs ${
                                    ORIGIN_COLOR[code] ?? 'bg-slate-400'
                                  }`}
                                />
                              ))}
                            </div>
                            {msg.marks.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {msg.marks.map((mark) => (
                                  <span
                                    key={mark.id}
                                    className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-mono text-slate-700"
                                  >
                                    {mark.type.toUpperCase()} · {mark.label}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })
                )}
              </div>

              {!vm.autoScrollPinned && (
                <button
                  type="button"
                  onClick={() => void actions.scrollToBottom()}
                  className="absolute bottom-3 right-4 px-3 py-1.5 rounded-full bg-slate-900/90 text-white text-xs font-medium shadow-md hover:bg-slate-900"
                >
                  ↓ 최신 응답 보기
                </button>
              )}
            </div>

            {/* Composer */}
            <div className="border-t border-slate-200 bg-white p-4 space-y-3">
              <textarea
                ref={composerRef.setRef}
                data-testid="chat-composer"
                rows={2}
                value={vm.draftText}
                onChange={(e) => void actions.setDraftText(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="프롬프트를 입력하세요 (Enter 전송 · Shift+Enter 줄바꿈)"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 resize-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="disconnect-resume-btn"
                    disabled={!vm.isStreaming}
                    onClick={() => void actions.triggerDisconnectResume()}
                    className="px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-45 text-amber-900 text-xs font-medium whitespace-nowrap"
                  >
                    ⚡ 연결 끊기 (재개 테스트)
                  </button>
                  <button
                    type="button"
                    data-testid="stop-stream-btn"
                    disabled={!vm.isStreaming}
                    onClick={() => void actions.stopStreaming()}
                    className="px-3 py-1.5 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 disabled:opacity-45 text-rose-800 text-xs font-medium whitespace-nowrap"
                  >
                    ⏹ 중지
                  </button>
                  <button
                    type="button"
                    data-testid="regenerate-btn"
                    disabled={vm.isStreaming || !vm.summary.hasUserPrompt}
                    onClick={() => void actions.regenerateLastReply()}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-45 text-slate-700 text-xs font-medium whitespace-nowrap"
                  >
                    ↻ 재생성
                  </button>
                </div>

                <button
                  type="button"
                  data-testid="send-prompt-btn"
                  onClick={() => void actions.sendPrompt()}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-2xs transition-colors whitespace-nowrap"
                >
                  {vm.isStreaming ? '전송 차단 테스트' : '메시지 전송 →'}
                </button>
              </div>
            </div>
          </section>

          {/* Right: Resilience Fault Lab + Action Guard Trace */}
          <aside className="space-y-4">
            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
              <h2 className="text-sm font-bold text-slate-900">
                🧪 장애 복구 &amp; 스트림 정책 실험실
              </h2>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>chunkWindowMs (전송 청크 간격)</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {vm.streamConfig.chunkWindowMs}ms
                  </span>
                </div>
                <input
                  type="range"
                  min={25}
                  max={120}
                  step={5}
                  value={vm.streamConfig.chunkWindowMs}
                  onChange={(e) =>
                    void actions.updateStreamConfig({
                      chunkWindowMs: Number.parseInt(e.target.value, 10),
                    })
                  }
                  className="w-full accent-indigo-600 cursor-pointer"
                />
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100 text-xs text-slate-700">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>다음 전송 실패 주입 (낙관적 롤백/재시도)</span>
                  <input
                    type="checkbox"
                    data-testid="fault-fail-send"
                    checked={vm.streamConfig.failNextSend}
                    onChange={(e) =>
                      void actions.updateStreamConfig({
                        failNextSend: e.target.checked,
                      })
                    }
                    className="rounded border-slate-300 text-rose-600"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>중복 청크 재전송 주입 (무시 검증)</span>
                  <input
                    type="checkbox"
                    data-testid="fault-duplicate"
                    checked={vm.faultConfig.injectDuplicate}
                    onChange={(e) =>
                      void actions.updateFaultConfig({
                        injectDuplicate: e.target.checked,
                      })
                    }
                    className="rounded border-slate-300 text-indigo-600"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>청크 유실 주입 (Gap-Fill 복구)</span>
                  <input
                    type="checkbox"
                    data-testid="fault-gap"
                    checked={vm.faultConfig.injectGap}
                    onChange={(e) =>
                      void actions.updateFaultConfig({
                        injectGap: e.target.checked,
                      })
                    }
                    className="rounded border-slate-300 text-amber-600"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>청크 손상 주입 (SHA-256 재요청)</span>
                  <input
                    type="checkbox"
                    data-testid="fault-corrupt"
                    checked={vm.faultConfig.injectCorrupt}
                    onChange={(e) =>
                      void actions.updateFaultConfig({
                        injectCorrupt: e.target.checked,
                      })
                    }
                    className="rounded border-slate-300 text-rose-600"
                  />
                </label>
              </div>
            </section>

            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">
                  🛡️ Action Guard &amp; Stream 트레이스
                </h2>
                <span className="text-xs font-mono text-slate-500">
                  차단 {vm.summary.blockedGuards}건
                </span>
              </div>

              {vm.guardTrace.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-xs text-slate-500 text-center">
                  메시지 전송, 빈 입력 차단, 연결 끊김·재개 이력이 실시간으로
                  기록됩니다.
                </div>
              ) : (
                <ul
                  data-testid="chunk-guard-trace"
                  className="space-y-1.5 text-xs max-h-64 overflow-y-auto"
                >
                  {vm.guardTrace.map((entry) => (
                    <li
                      key={entry.id}
                      className={`rounded-lg border px-2.5 py-2 ${
                        entry.outcome === 'blocked'
                          ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                          : 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold">
                          {entry.reason}
                        </span>
                        <span className="text-[10px] font-mono opacity-75">
                          {entry.action}
                        </span>
                      </div>
                      <p className="text-[11px] opacity-85 mt-0.5 truncate">
                        {entry.detail}
                      </p>
                    </li>
                  ))}
                </ul>
              )}

              {vm.toolObservations.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-1">
                  <div className="text-[11px] font-semibold text-slate-700">
                    Tool Observation Sink
                  </div>
                  {vm.toolObservations.map((obs, idx) => (
                    <div
                      key={`${obs}-${idx}`}
                      className="text-[11px] font-mono text-slate-600 bg-slate-50 rounded px-2 py-1 truncate"
                    >
                      {obs}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
}
