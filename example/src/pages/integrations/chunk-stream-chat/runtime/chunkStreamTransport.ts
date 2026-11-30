import {
  buildDeterministicReplyScript,
  type ChunkOrigin,
  computeSimpleDigest,
  type FaultConfig,
  type ScriptedToolProposal,
} from '../business/chunk-stream-chat-rules';

export type TransportStreamEvent =
  | {
      type: 'chunk';
      sequence: number;
      text: string;
      origin: ChunkOrigin;
      duplicateInjected?: boolean;
    }
  | {
      type: 'fault-note';
      sequence: number;
      label: string;
    }
  | {
      type: 'tool-proposal';
      proposal: ScriptedToolProposal;
    }
  | {
      type: 'sealed';
      fullText: string;
      textSha256: string;
    };

export interface ChunkStreamTransportPort {
  readonly kind: 'simulator' | 'live-http';
  checkHealth(signal?: AbortSignal): Promise<{ ok: boolean; detail: string }>;
  ensureConversation(
    chunkWindowMs: number,
    signal?: AbortSignal
  ): Promise<string>;
  sendUserMessage(options: {
    conversationId: string;
    prompt: string;
    turnSeed: number;
    chunkWindowMs: number;
    signal?: AbortSignal;
  }): Promise<{ messageId: string }>;
  streamReply(options: {
    messageId: string;
    prompt: string;
    turnSeed: number;
    fromSequence: number;
    chunkWindowMs: number;
    faults: FaultConfig;
    signal: AbortSignal;
  }): AsyncIterable<TransportStreamEvent>;
  stopReply(messageId: string, signal?: AbortSignal): Promise<void>;
}

function waitAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return signal.aborted
      ? Promise.reject(new DOMException('Aborted', 'AbortError'))
      : Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Deterministic `chat-text@v1` simulator supporting `fromSequence` resume,
 * duplicate/gap/corrupt recovery faults, and inline tool proposals.
 */
export function createSimulatorTransport(
  stepDelayMs?: number
): ChunkStreamTransportPort {
  const proposedToolsByMessage = new Set<string>();
  const gapInjectedByMessage = new Set<string>();
  const corruptInjectedByMessage = new Set<string>();
  const dupInjectedByMessage = new Set<string>();

  return {
    kind: 'simulator',

    async checkHealth() {
      return {
        ok: true,
        detail: 'Built-in chat-text@v1 protocol simulator active',
      };
    },

    async ensureConversation() {
      return 'sim-conv-1';
    },

    async sendUserMessage({ turnSeed }) {
      return { messageId: `sim-msg-${turnSeed}` };
    },

    async *streamReply({
      messageId,
      prompt,
      turnSeed,
      fromSequence,
      chunkWindowMs,
      faults,
      signal,
    }) {
      const script = buildDeterministicReplyScript(prompt, turnSeed);
      const pace =
        stepDelayMs ?? Math.max(40, Math.min(220, chunkWindowMs * 2));
      const fullText = script.chunks.join('');

      for (let seq = fromSequence; seq < script.chunks.length; seq++) {
        await waitAbortable(pace, signal);

        // Gap fault: skip one sequence briefly, then recover via gap-fill ('g')
        if (
          faults.injectGap &&
          seq === 1 &&
          seq + 1 < script.chunks.length &&
          !gapInjectedByMessage.has(messageId)
        ) {
          gapInjectedByMessage.add(messageId);
          yield {
            type: 'fault-note',
            sequence: seq,
            label: `SEQ ${seq} 유실 감지 → Gap-Fill 복구`,
          };
          yield {
            type: 'chunk',
            sequence: seq,
            text: script.chunks[seq]!,
            origin: 'g',
          };
        } else if (
          faults.injectCorrupt &&
          seq === 2 &&
          !corruptInjectedByMessage.has(messageId)
        ) {
          corruptInjectedByMessage.add(messageId);
          yield {
            type: 'fault-note',
            sequence: seq,
            label: `SEQ ${seq} SHA-256 불일치 → 단일 청크 재요청`,
          };
          yield {
            type: 'chunk',
            sequence: seq,
            text: script.chunks[seq]!,
            origin: 'r',
          };
        } else {
          yield {
            type: 'chunk',
            sequence: seq,
            text: script.chunks[seq]!,
            origin: 'n',
          };
        }

        // Duplicate fault: re-deliver sequence 0 after delivering chunk >= 1
        if (
          faults.injectDuplicate &&
          seq >= 1 &&
          !dupInjectedByMessage.has(messageId)
        ) {
          dupInjectedByMessage.add(messageId);
          yield {
            type: 'chunk',
            sequence: 0,
            text: script.chunks[0]!,
            origin: 'n',
            duplicateInjected: true,
          };
        }

        for (const proposal of script.toolProposals) {
          const propKey = `${messageId}:${proposal.callId}`;
          if (
            proposal.atSequence === seq &&
            !proposedToolsByMessage.has(propKey)
          ) {
            proposedToolsByMessage.add(propKey);
            yield {
              type: 'tool-proposal',
              proposal,
            };
          }
        }
      }

      yield {
        type: 'sealed',
        fullText,
        textSha256: computeSimpleDigest(fullText),
      };
    },

    async stopReply() {
      // Simulator stops immediately via AbortSignal
    },
  };
}

interface ParsedSseEvent {
  event: string;
  id: string;
  data: string;
}

function parseSseFrames(buffer: string): {
  events: ParsedSseEvent[];
  rest: string;
} {
  const events: ParsedSseEvent[] = [];
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const rest = blocks.pop() ?? '';

  for (const block of blocks) {
    let eventName = 'message';
    let id = '';
    const dataLines: string[] = [];

    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) continue;
      const colonIdx = line.indexOf(':');
      const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
      const rawValue = colonIdx === -1 ? '' : line.slice(colonIdx + 1);
      const value = rawValue.startsWith(' ') ? rawValue.slice(1) : rawValue;

      if (field === 'event') eventName = value;
      else if (field === 'id') id = value;
      else if (field === 'data') dataLines.push(value);
    }

    if (dataLines.length > 0) {
      events.push({ event: eventName, id, data: dataLines.join('\n') });
    }
  }

  return { events, rest };
}

/**
 * Live HTTP/SSE adapter speaking `chat-text@v1` to `/Users/junwoobang/project/chunk-stream`
 * (`npm run demo:chat`, default `127.0.0.1:4180`, proxied through `/chunk-stream-api/` in Vite).
 */
export function createHttpChunkStreamTransport(
  baseUrl = '/chunk-stream-api/',
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis)
): ChunkStreamTransportPort {
  let cachedConversationId: string | null = null;

  const resolveUrl = (path: string) => {
    const cleanBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    const cleanPath = path.startsWith('/') ? path.slice(1) : path;
    return `${cleanBase}${cleanPath}`;
  };

  const jsonRequest = async <T>(
    method: string,
    path: string,
    body?: unknown,
    signal?: AbortSignal
  ): Promise<T> => {
    const res = await fetchImpl(resolveUrl(path), {
      method,
      signal,
      cache: 'no-store',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`chunk-stream HTTP ${res.status} (${path})`);
    }
    return (await res.json()) as T;
  };

  return {
    kind: 'live-http',

    async checkHealth(signal) {
      try {
        const res = await jsonRequest<{ conversationId: string }>(
          'POST',
          'chat/conversations',
          {},
          signal
        );
        cachedConversationId = res.conversationId;
        return {
          ok: true,
          detail: `chunk-stream 서버 연결됨 (${res.conversationId})`,
        };
      } catch (error) {
        return {
          ok: false,
          detail:
            error instanceof Error
              ? `서버 미연결: ${error.message}`
              : 'chunk-stream 서버 응답 없음',
        };
      }
    },

    async ensureConversation(chunkWindowMs, signal) {
      if (cachedConversationId) return cachedConversationId;
      const created = await jsonRequest<{ conversationId: string }>(
        'POST',
        'chat/conversations',
        { chunkWindowMs },
        signal
      );
      cachedConversationId = created.conversationId;
      return created.conversationId;
    },

    async sendUserMessage({ conversationId, prompt, chunkWindowMs, signal }) {
      const result = await jsonRequest<{
        assistant: { id: string };
      }>(
        'POST',
        `chat/conversations/${encodeURIComponent(conversationId)}/messages`,
        { text: prompt, chunkWindowMs },
        signal
      );
      return { messageId: result.assistant.id };
    },

    async *streamReply({ messageId, fromSequence, signal }) {
      const headers: Record<string, string> = { Accept: 'text/event-stream' };
      if (fromSequence > 0) {
        headers['Last-Event-ID'] = String(fromSequence - 1);
      }
      const res = await fetchImpl(
        resolveUrl(`chat/messages/${encodeURIComponent(messageId)}/stream`),
        {
          headers,
          signal,
          cache: 'no-store',
        }
      );
      if (!res.ok || !res.body) {
        throw new Error(`SSE stream failed with HTTP ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let remainder = '';
      let assembled = '';

      try {
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          remainder += decoder.decode(part.value, { stream: true });
          const parsed = parseSseFrames(remainder);
          remainder = parsed.rest;

          for (const evt of parsed.events) {
            if (evt.event === 'chunk') {
              const payload = JSON.parse(evt.data) as { text?: string };
              const seq = Number.parseInt(evt.id, 10);
              const text = payload.text ?? '';
              assembled += text;
              yield {
                type: 'chunk',
                sequence: Number.isFinite(seq) ? seq : 0,
                text,
                origin: 'n',
              };
            } else if (evt.event === 'end') {
              const payload = JSON.parse(evt.data) as { textSha256?: string };
              yield {
                type: 'sealed',
                fullText: assembled,
                textSha256:
                  payload.textSha256 ?? computeSimpleDigest(assembled),
              };
            } else if (evt.event === 'sealed') {
              const payload = JSON.parse(evt.data) as {
                text?: string;
                textSha256?: string;
              };
              const full = payload.text ?? assembled;
              yield {
                type: 'sealed',
                fullText: full,
                textSha256: payload.textSha256 ?? computeSimpleDigest(full),
              };
            }
          }
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
    },

    async stopReply(messageId, signal) {
      await jsonRequest(
        'POST',
        `chat/messages/${encodeURIComponent(messageId)}/stop`,
        {},
        signal
      );
    },
  };
}
