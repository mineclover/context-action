export type ChunkOrigin = 'n' | 's' | 'g' | 'r' | 'o';

export type StreamTransportMode = 'simulator' | 'live-http';
export type RevealMode = 'typing' | 'instant';
export type StreamConnectionState =
  | 'idle'
  | 'optimistic'
  | 'connecting'
  | 'streaming'
  | 'reconnecting'
  | 'complete'
  | 'failed';

export type OptimisticUserStatus = 'optimistic' | 'confirmed' | 'failed';
export type AssistantReplyStatus =
  | 'pending'
  | 'streaming'
  | 'reconnecting'
  | 'complete'
  | 'stopped'
  | 'failed';

export interface TimelineMark {
  id: string;
  type: 'disconnect' | 'resume' | 'sealed' | 'fault' | 'tool';
  seq: number;
  label: string;
}

export type ToolName =
  | 'inspect_stream_metrics'
  | 'inspect_conversation_cache'
  | 'apply_stream_policy'
  | 'toggle_fault_resilience_profile'
  | 'enable_at_rest_encryption'
  | 'purge_unsealed_cache';

export type ToolRiskLevel = 'safe' | 'moderate' | 'high';
export type ToolCategory =
  | 'diagnostics'
  | 'policy'
  | 'resilience'
  | 'security'
  | 'storage';

export interface ToolCallCard {
  callId: string;
  approvalId?: string;
  toolName: ToolName;
  title: string;
  description: string;
  args: Record<string, unknown>;
  readOnly: boolean;
  riskLevel: ToolRiskLevel;
  category: ToolCategory;
  impactSummary: string;
  elapsedMs?: number;
  status: 'pending-approval' | 'running' | 'completed' | 'denied';
  resultSummary?: string;
}

export interface ReplyCounts {
  network: number;
  restored: number;
  gapFilled: number;
  refetched: number;
  duplicates: number;
  reconnects: number;
  sealed: number;
}

export interface UserChatMessage {
  id: string;
  role: 'user';
  text: string;
  createdAt: number;
  status: OptimisticUserStatus;
  errorMessage?: string;
  retryPrompt?: string;
}

export interface AssistantChatMessage {
  id: string;
  role: 'assistant';
  replyTo: string;
  serverMessageId?: string;
  createdAt: number;
  status: AssistantReplyStatus;
  receivedText: string;
  displayedText: string;
  nextSequence: number;
  origins: string;
  marks: TimelineMark[];
  counts: ReplyCounts;
  toolCards: ToolCallCard[];
  sealed: boolean;
  textSha256?: string;
  backlogGraphemes: number;
  paceGraphemesPerSec: number;
  errorMessage?: string;
}

export type ChatStreamMessage = UserChatMessage | AssistantChatMessage;

export interface StreamConfig {
  chunkWindowMs: number;
  reconnectDelayMs: number;
  failNextSend: boolean;
  encryptionEnabled: boolean;
  purgedHotBytes: number;
}

export interface FaultConfig {
  injectDuplicate: boolean;
  injectGap: boolean;
  injectCorrupt: boolean;
}

export interface GuardTraceEntry {
  id: string;
  action: string;
  outcome: 'allowed' | 'blocked';
  reason: string;
  detail: string;
  timestamp: number;
}

export interface LiveServerStatus {
  baseUrl: string;
  reachable: boolean;
  checking: boolean;
  conversationId: string | null;
  lastCheckedAt: number | null;
  note: string;
}

export interface ScriptedToolProposal {
  atSequence: number;
  callId: string;
  toolName: ToolName;
  title: string;
  description: string;
  args: Record<string, unknown>;
  readOnly: boolean;
  riskLevel: ToolRiskLevel;
  category: ToolCategory;
  impactSummary: string;
}

export interface DeterministicReplyScript {
  chunks: string[];
  toolProposals: ScriptedToolProposal[];
}

export const DEFAULT_CHUNK_WINDOW_MS = 45;
export const DEFAULT_RECONNECT_DELAY_MS = 1600;
export const SIMULATOR_TOKEN_STEP_MS = 38;

export const INITIAL_STREAM_CONFIG: StreamConfig = {
  chunkWindowMs: DEFAULT_CHUNK_WINDOW_MS,
  reconnectDelayMs: DEFAULT_RECONNECT_DELAY_MS,
  failNextSend: false,
  encryptionEnabled: false,
  purgedHotBytes: 0,
};

export const INITIAL_FAULT_CONFIG: FaultConfig = {
  injectDuplicate: false,
  injectGap: false,
  injectCorrupt: false,
};

export const INITIAL_LIVE_SERVER_STATUS: LiveServerStatus = {
  baseUrl: '/chunk-stream-api/',
  reachable: false,
  checking: false,
  conversationId: null,
  lastCheckedAt: null,
  note: '내장 시뮬레이터(chat-text@v1) 활성 · 로컬 서버(127.0.0.1:4180) 미확인',
};

type SegmenterLike = {
  segment(input: string): Iterable<{ segment: string }>;
};

type SegmenterConstructor = new (
  locales?: string | string[],
  options?: { granularity?: 'grapheme' | 'word' | 'sentence' }
) => SegmenterLike;

function defaultSegmenter(): (text: string) => string[] {
  const SegmenterCtor =
    typeof Intl !== 'undefined'
      ? (Intl as unknown as { Segmenter?: SegmenterConstructor }).Segmenter
      : undefined;
  if (typeof SegmenterCtor === 'function') {
    const seg = new SegmenterCtor(undefined, { granularity: 'grapheme' });
    return (text) => Array.from(seg.segment(text), (s) => s.segment);
  }
  return (text) => Array.from(text);
}

/**
 * Pure TypeScript grapheme-safe Typewriter mirroring `chunk-stream/src/chat/typewriter.js`:
 * splits Hangul & emoji cleanly by grapheme cluster, holds the open trailing grapheme until
 * followed or completed, and adapts pace so display stays bounded behind incoming chunks.
 */
export class GraphemeTypewriter {
  readonly baseRate: number;
  readonly maxLagMs: number;
  readonly finishMs: number;
  readonly resumeGapMs: number;
  readonly rateWindowMs: number;
  readonly headroom: number;
  readonly follow: boolean;
  private readonly now: () => number;
  private readonly segment: (text: string) => string[];
  private readonly rateLog: Array<{ at: number; n: number }> = [];
  private firstArrival: number | null = null;
  private received = '';
  private ends: number[] = [];
  private deadlines: number[] = [];
  private arrivals: number[] = [];
  private stableEnd = 0;
  private complete = false;
  private shown = 0;
  private carry = 0;
  private lastTickAt: number | null = null;

  paceRate: number;
  lagStats = { count: 0, sum: 0, max: 0 };

  constructor(options?: {
    baseRate?: number;
    maxLagMs?: number;
    finishMs?: number;
    resumeGapMs?: number;
    now?: () => number;
    follow?: boolean;
    rateWindowMs?: number;
    headroom?: number;
  }) {
    this.baseRate = options?.baseRate ?? 52;
    this.maxLagMs = options?.maxLagMs ?? 240;
    this.finishMs = options?.finishMs ?? 160;
    this.resumeGapMs = options?.resumeGapMs ?? 500;
    this.now = options?.now ?? (() => Date.now());
    this.segment = defaultSegmenter();
    this.follow = options?.follow ?? true;
    this.rateWindowMs = options?.rateWindowMs ?? 1000;
    this.headroom = options?.headroom ?? 1.25;
    this.paceRate = this.baseRate;
  }

  update(
    text: string,
    options?: { complete?: boolean; instant?: boolean }
  ): this {
    if (!text.startsWith(this.received)) {
      throw new Error('GraphemeTypewriter expects append-only text');
    }
    const at = this.now();
    const complete = options?.complete ?? false;
    const instant = options?.instant ?? false;

    if (this.shown >= this.ends.length) {
      this.lastTickAt = at;
    }

    if (text.length > this.received.length || (complete && !this.complete)) {
      this.received = text;
      const graphemes = this.segment(text.slice(this.stableEnd));
      const endsWithHighSurrogate =
        text.length > 0 &&
        text.charCodeAt(text.length - 1) >= 0xd800 &&
        text.charCodeAt(text.length - 1) <= 0xdbff;
      const open = complete ? 0 : endsWithHighSurrogate ? 2 : 1;
      const settled = Math.max(0, graphemes.length - open);
      let offset = this.stableEnd;

      for (let i = 0; i < settled; i++) {
        offset += graphemes[i]!.length;
        this.ends.push(offset);
        this.deadlines.push(at + this.maxLagMs);
        this.arrivals.push(at);
      }

      if (!instant && settled > 0) {
        this.rateLog.push({ at, n: settled });
        if (this.firstArrival === null) this.firstArrival = at;
      }
      this.stableEnd = offset;
    }

    if (complete && !this.complete) {
      this.complete = true;
      const finishBy = at + this.finishMs;
      for (let i = this.shown; i < this.deadlines.length; i++) {
        this.deadlines[i] = Math.min(this.deadlines[i]!, finishBy);
      }
    }

    if (instant) {
      this.flush(at);
    }

    return this;
  }

  flush(time = this.now()): string {
    this.reveal(this.ends.length, time);
    this.carry = 0;
    return this.text;
  }

  tick(time = this.now()): string {
    const dt =
      this.lastTickAt === null ? 0 : Math.max(0, time - this.lastTickAt);
    this.lastTickAt = time;
    const available = this.ends.length;

    if (this.shown >= available) {
      this.carry = 0;
      return this.text;
    }

    if (dt >= this.resumeGapMs) {
      this.reveal(available, time);
      this.carry = 0;
      return this.text;
    }

    this.paceRate = Math.round(this.computePace(time));
    this.carry += (dt / 1000) * this.paceRate;
    let next = this.shown + Math.floor(this.carry);
    this.carry -= Math.floor(this.carry);

    while (next < available && this.deadlines[next]! <= time) {
      next++;
    }
    this.reveal(Math.min(available, Math.max(this.shown, next)), time);
    return this.text;
  }

  private computePace(time: number): number {
    if (!this.follow) return this.baseRate;
    const from = time - this.rateWindowMs;
    while (this.rateLog.length > 0 && this.rateLog[0]!.at < from) {
      this.rateLog.shift();
    }
    let count = 0;
    for (const item of this.rateLog) count += item.n;
    const span = Math.min(
      this.rateWindowMs,
      Math.max(
        250,
        this.firstArrival === null
          ? this.rateWindowMs
          : time - this.firstArrival
      )
    );
    return Math.max(this.baseRate, (count / (span / 1000)) * this.headroom);
  }

  private reveal(to: number, time: number): void {
    for (let i = this.shown; i < to; i++) {
      const lag = Math.max(0, time - this.arrivals[i]!);
      this.lagStats.count += 1;
      this.lagStats.sum += lag;
      if (lag > this.lagStats.max) this.lagStats.max = lag;
    }
    if (to > this.shown) this.shown = to;
  }

  get text(): string {
    return this.received.slice(0, this.shown ? this.ends[this.shown - 1]! : 0);
  }

  get backlog(): number {
    return Math.max(0, this.ends.length - this.shown);
  }
}

export function createEmptyCounts(): ReplyCounts {
  return {
    network: 0,
    restored: 0,
    gapFilled: 0,
    refetched: 0,
    duplicates: 0,
    reconnects: 0,
    sealed: 0,
  };
}

export function createOptimisticTurn(
  prompt: string,
  turnIndex: number,
  now = Date.now()
): {
  userMessage: UserChatMessage;
  assistantMessage: AssistantChatMessage;
} {
  const userId = `user-turn-${turnIndex}`;
  const assistantId = `assistant-turn-${turnIndex}`;

  return {
    userMessage: {
      id: userId,
      role: 'user',
      text: prompt,
      createdAt: now,
      status: 'optimistic',
      retryPrompt: prompt,
    },
    assistantMessage: {
      id: assistantId,
      role: 'assistant',
      replyTo: userId,
      createdAt: now,
      status: 'pending',
      receivedText: '',
      displayedText: '',
      nextSequence: 0,
      origins: '',
      marks: [],
      counts: createEmptyCounts(),
      toolCards: [],
      sealed: false,
      backlogGraphemes: 0,
      paceGraphemesPerSec: 0,
    },
  };
}

export function confirmOptimisticTurn(
  messages: ChatStreamMessage[],
  userId: string,
  assistantId: string,
  serverMessageId?: string
): ChatStreamMessage[] {
  return messages.map((msg) => {
    if (msg.id === userId && msg.role === 'user') {
      return { ...msg, status: 'confirmed', errorMessage: undefined };
    }
    if (msg.id === assistantId && msg.role === 'assistant') {
      return {
        ...msg,
        status: 'streaming',
        serverMessageId: serverMessageId ?? msg.serverMessageId,
        errorMessage: undefined,
      };
    }
    return msg;
  });
}

export function markTurnFailed(
  messages: ChatStreamMessage[],
  userId: string,
  assistantId: string,
  errorMessage: string
): ChatStreamMessage[] {
  return messages.map((msg) => {
    if (msg.id === userId && msg.role === 'user') {
      return { ...msg, status: 'failed', errorMessage };
    }
    if (msg.id === assistantId && msg.role === 'assistant') {
      return { ...msg, status: 'failed', errorMessage };
    }
    return msg;
  });
}

export function rollbackFailedTurn(
  messages: ChatStreamMessage[],
  userId: string
): ChatStreamMessage[] {
  return messages.filter(
    (msg) =>
      msg.id !== userId && !(msg.role === 'assistant' && msg.replyTo === userId)
  );
}

export function applyStreamChunk(
  messages: ChatStreamMessage[],
  assistantId: string,
  chunk: {
    sequence: number;
    text: string;
    origin: ChunkOrigin;
  }
): {
  messages: ChatStreamMessage[];
  applied: boolean;
  duplicate: boolean;
} {
  let applied = false;
  let duplicate = false;

  const nextMessages = messages.map((msg) => {
    if (msg.id !== assistantId || msg.role !== 'assistant') return msg;

    if (chunk.sequence < msg.nextSequence) {
      duplicate = true;
      return {
        ...msg,
        counts: {
          ...msg.counts,
          duplicates: msg.counts.duplicates + 1,
        },
      };
    }

    applied = true;
    const nextCounts: ReplyCounts = {
      ...msg.counts,
      network: msg.counts.network + (chunk.origin === 'n' ? 1 : 0),
      restored: msg.counts.restored + (chunk.origin === 's' ? 1 : 0),
      gapFilled: msg.counts.gapFilled + (chunk.origin === 'g' ? 1 : 0),
      refetched: msg.counts.refetched + (chunk.origin === 'r' ? 1 : 0),
    };

    return {
      ...msg,
      status: 'streaming' as const,
      receivedText: msg.receivedText + chunk.text,
      nextSequence: chunk.sequence + 1,
      origins: msg.origins + chunk.origin,
      counts: nextCounts,
    };
  });

  return { messages: nextMessages, applied, duplicate };
}

export function updateDisplayedText(
  messages: ChatStreamMessage[],
  assistantId: string,
  displayedText: string,
  backlogGraphemes: number,
  paceGraphemesPerSec: number
): ChatStreamMessage[] {
  return messages.map((msg) => {
    if (msg.id !== assistantId || msg.role !== 'assistant') return msg;
    if (
      msg.displayedText === displayedText &&
      msg.backlogGraphemes === backlogGraphemes &&
      msg.paceGraphemesPerSec === paceGraphemesPerSec
    ) {
      return msg;
    }
    return {
      ...msg,
      displayedText,
      backlogGraphemes,
      paceGraphemesPerSec,
    };
  });
}

export function appendTimelineMark(
  messages: ChatStreamMessage[],
  assistantId: string,
  mark: TimelineMark,
  options?: {
    nextStatus?: AssistantReplyStatus;
    incrementReconnect?: boolean;
  }
): ChatStreamMessage[] {
  return messages.map((msg) => {
    if (msg.id !== assistantId || msg.role !== 'assistant') return msg;
    return {
      ...msg,
      status: options?.nextStatus ?? msg.status,
      marks: [...msg.marks, mark],
      counts: options?.incrementReconnect
        ? { ...msg.counts, reconnects: msg.counts.reconnects + 1 }
        : msg.counts,
    };
  });
}

export function sealAssistantMessage(
  messages: ChatStreamMessage[],
  assistantId: string,
  options: {
    status: 'complete' | 'stopped' | 'failed';
    fullText?: string;
    textSha256?: string;
    errorMessage?: string;
  }
): ChatStreamMessage[] {
  return messages.map((msg) => {
    if (msg.id !== assistantId || msg.role !== 'assistant') return msg;
    const finalText = options.fullText ?? msg.receivedText;
    const markId = `mark-seal-${msg.marks.length + 1}`;
    const shouldAddSealMark = options.status === 'complete';

    return {
      ...msg,
      status: options.status,
      receivedText: finalText,
      displayedText: finalText,
      backlogGraphemes: 0,
      sealed: options.status === 'complete',
      textSha256: options.textSha256 ?? msg.textSha256,
      errorMessage: options.errorMessage,
      counts:
        options.status === 'complete'
          ? { ...msg.counts, sealed: msg.counts.sealed + 1 }
          : msg.counts,
      marks: shouldAddSealMark
        ? [
            ...msg.marks,
            {
              id: markId,
              type: 'sealed',
              seq: msg.nextSequence,
              label: `SEALED (${msg.nextSequence} chunks)`,
            },
          ]
        : msg.marks,
    };
  });
}

export function upsertToolCard(
  messages: ChatStreamMessage[],
  assistantId: string,
  card: ToolCallCard
): ChatStreamMessage[] {
  return messages.map((msg) => {
    if (msg.id !== assistantId || msg.role !== 'assistant') return msg;
    const exists = msg.toolCards.some((item) => item.callId === card.callId);
    return {
      ...msg,
      toolCards: exists
        ? msg.toolCards.map((item) =>
            item.callId === card.callId ? card : item
          )
        : [...msg.toolCards, card],
    };
  });
}

export function updateToolCardStatus(
  messages: ChatStreamMessage[],
  callId: string,
  patch: Partial<ToolCallCard>
): ChatStreamMessage[] {
  return messages.map((msg) => {
    if (msg.role !== 'assistant') return msg;
    if (!msg.toolCards.some((c) => c.callId === callId)) return msg;
    return {
      ...msg,
      toolCards: msg.toolCards.map((c) =>
        c.callId === callId ? { ...c, ...patch } : c
      ),
    };
  });
}

export function appendGuardTrace(
  trace: GuardTraceEntry[],
  entry: GuardTraceEntry,
  maxEntries = 10
): GuardTraceEntry[] {
  return [entry, ...trace].slice(0, maxEntries);
}

export function computeSimpleDigest(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

function buildProposalCatalog(
  turnSeed: number
): Record<ToolName, ScriptedToolProposal> {
  return {
    inspect_stream_metrics: {
      atSequence: 0,
      callId: `tool-inspect-metrics-${turnSeed}`,
      toolName: 'inspect_stream_metrics',
      title: '스트림 버퍼·시퀀스 진단',
      description:
        '읽기 전용 도구가 현재 chunkWindowMs 및 시퀀스 진행 상태를 점검합니다.',
      args: { scope: 'active-turn' },
      readOnly: true,
      riskLevel: 'safe',
      category: 'diagnostics',
      impactSummary: '상태 변경 없음 (Read-Only Telemetry)',
    },
    inspect_conversation_cache: {
      atSequence: 1,
      callId: `tool-inspect-cache-${turnSeed}`,
      toolName: 'inspect_conversation_cache',
      title: 'IndexedDB 핫 청크·암호화 상태 점검',
      description:
        '현재 미봉인 핫 청크 크기와 AES-GCM 키 활성화 여부를 조회합니다.',
      args: { namespace: 'chunk-stream-chat' },
      readOnly: true,
      riskLevel: 'safe',
      category: 'storage',
      impactSummary: '저장소 메타데이터만 조회 (Read-Only)',
    },
    apply_stream_policy: {
      atSequence: 2,
      callId: `tool-policy-${turnSeed}`,
      toolName: 'apply_stream_policy',
      title: '저지연 chunkWindowMs 정책 적용',
      description:
        '승인 시 적응형 chunkWindowMs를 30ms와 타이핑 모드로 전환합니다.',
      args: { chunkWindowMs: 30, revealMode: 'typing' },
      readOnly: false,
      riskLevel: 'moderate',
      category: 'policy',
      impactSummary: '전송 청크 간격(45ms → 30ms) 실시간 조정',
    },
    toggle_fault_resilience_profile: {
      atSequence: 3,
      callId: `tool-resilience-${turnSeed}`,
      toolName: 'toggle_fault_resilience_profile',
      title: 'Gap-Fill · 중복 무시 복원 프로필 활성화',
      description:
        '장애 복구 실험실의 Gap-Fill·중복 방지 및 빠른 재연결 지연(900ms)을 켭니다.',
      args: { injectGap: true, injectDuplicate: true, reconnectDelayMs: 900 },
      readOnly: false,
      riskLevel: 'moderate',
      category: 'resilience',
      impactSummary: '복원 옵션 및 재연결 대기시간 변경',
    },
    enable_at_rest_encryption: {
      atSequence: 4,
      callId: `tool-encrypt-${turnSeed}`,
      toolName: 'enable_at_rest_encryption',
      title: 'AES-GCM 로컬 저장 암호화 활성화',
      description:
        '로컬 대화 청크·봉인 레코드에 non-extractable CryptoKey 암호화를 적용합니다.',
      args: { algorithm: 'AES-GCM-256', extractable: false },
      readOnly: false,
      riskLevel: 'high',
      category: 'security',
      impactSummary: '보안 정책 변경 · 로컬 저장 키 바인딩',
    },
    purge_unsealed_cache: {
      atSequence: 5,
      callId: `tool-purge-${turnSeed}`,
      toolName: 'purge_unsealed_cache',
      title: '미봉인 핫 청크 임시 버퍼 정리',
      description:
        '완료·봉인되지 않은 핫 청크 버퍼(4,096B)를 회수해 메모리를 확보합니다.',
      args: { scope: 'hot-unsealed', maxAgeMs: 0 },
      readOnly: false,
      riskLevel: 'high',
      category: 'storage',
      impactSummary: '파괴적 정리 · 미봉인 임시 캐시 영구 삭제',
    },
  };
}

export function buildDeterministicReplyScript(
  prompt: string,
  turnSeed: number
): DeterministicReplyScript {
  const normalized = prompt.toLowerCase();
  const catalog = buildProposalCatalog(turnSeed);

  const isBatchAudit =
    normalized.includes('배치') ||
    normalized.includes('다중') ||
    normalized.includes('전체') ||
    normalized.includes('감사') ||
    normalized.includes('batch') ||
    normalized.includes('audit') ||
    normalized.includes('6종');

  const isSecurityFlow =
    normalized.includes('보안') ||
    normalized.includes('암호화') ||
    normalized.includes('캐시') ||
    normalized.includes('security') ||
    normalized.includes('cache');

  const wantsToolFlow =
    isBatchAudit ||
    isSecurityFlow ||
    normalized.includes('도구') ||
    normalized.includes('정책') ||
    normalized.includes('tool') ||
    normalized.includes('policy') ||
    normalized.includes('window') ||
    normalized.includes('속도');

  let toolProposals: ScriptedToolProposal[] = [];
  if (isBatchAudit) {
    toolProposals = [
      { ...catalog.inspect_stream_metrics, atSequence: 1 },
      { ...catalog.inspect_conversation_cache, atSequence: 1 },
      { ...catalog.apply_stream_policy, atSequence: 2 },
      { ...catalog.toggle_fault_resilience_profile, atSequence: 3 },
      { ...catalog.enable_at_rest_encryption, atSequence: 4 },
      { ...catalog.purge_unsealed_cache, atSequence: 5 },
    ];
  } else if (isSecurityFlow) {
    toolProposals = [
      { ...catalog.inspect_conversation_cache, atSequence: 1 },
      { ...catalog.enable_at_rest_encryption, atSequence: 3 },
      { ...catalog.purge_unsealed_cache, atSequence: 4 },
    ];
  } else if (wantsToolFlow) {
    toolProposals = [
      { ...catalog.inspect_stream_metrics, atSequence: 1 },
      { ...catalog.apply_stream_policy, atSequence: 3 },
      { ...catalog.toggle_fault_resilience_profile, atSequence: 4 },
    ];
  }

  const chunks = [
    `⚡ [chunk-stream × Context-Action] "${prompt.slice(0, 36)}${prompt.length > 36 ? '…' : ''}" 요청을 낙관적 턴으로 즉시 반영했습니다.\n\n`,
    '1. ActionGuard(Priority 100)가 빈 입력·중복 전송(`STREAM_IN_FLIGHT`)을 차단한 뒤, ',
    'StoreContext가 사용자 메시지와 pending 어시스턴트 버블을 즉시 커밋합니다.\n',
    '2. `chunk-stream`의 `chat-text@v1` 스트림은 각 청크의 `sequence`와 출처(`n` 네트워크 / `g` 갭 채움 / `r` 손상 재요청)를 기록합니다.\n',
    '3. 한글 조합형 문자열과 이모지(🧩✨🚀)는 `Intl.Segmenter` 그래핌 경계를 기준으로 Typewriter가 잘림 없이 부드럽게 출력합니다.\n',
    isBatchAudit
      ? '4. 6종 도구 호출 감사 배치를 실행해 읽기 전용 2건은 자동 완료하고, 정책·복원·보안·캐시 변경 4건은 승인 큐에 등록했습니다. 개별 또는 일괄 승인/거절을 테스트해 보세요.'
      : isSecurityFlow
        ? '4. 로컬 캐시 점검 후 AES-GCM 암호화 활성화 및 미봉인 버퍼 정리 등 고위험 도구 2건을 승인 큐에 올렸습니다.'
        : wantsToolFlow
          ? '4. 응답 중간에 `@context-action/tool-protocol` 진단 1건과 승인형 정책·복원 도구 2건을 생성했습니다.'
          : '4. 스트리밍 도중 **연결 끊기 (재개 테스트)**를 누르면 `Last-Event-ID` 기반으로 정확히 끊긴 다음 `sequence`부터 중복·누락 없이 이어집니다.',
  ];

  return { chunks, toolProposals };
}
