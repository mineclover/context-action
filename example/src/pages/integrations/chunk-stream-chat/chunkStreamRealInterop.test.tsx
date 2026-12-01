import fs from 'node:fs';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { ActionRegister } from '@context-action/core';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ChunkStreamChatActionProvider,
  ChunkStreamChatStoreProvider,
  type ChunkStreamChatStores,
  useChunkChatAction,
  useChunkChatCommandHandler,
  useChunkChatStore,
} from './contexts/ChunkStreamChatContexts';
import { createHttpChunkStreamTransport } from './runtime/chunkStreamTransport';

const CHUNK_STREAM_CHAT_ENTRY =
  '/Users/junwoobang/project/chunk-stream/src/chat/index.js';
const CHUNK_STREAM_SERVER_ENTRY =
  '/Users/junwoobang/project/chunk-stream/src/server/chat-server.js';

const HAS_LOCAL_CHUNK_STREAM =
  fs.existsSync(CHUNK_STREAM_CHAT_ENTRY) &&
  fs.existsSync(CHUNK_STREAM_SERVER_ENTRY);

const require = createRequire(import.meta.url);

interface ChunkStreamChatModule {
  HttpChatTransport: new (baseUrl: string) => unknown;
  ChatClient: new (
    opts: Record<string, unknown>
  ) => {
    open(cid?: string | null): Promise<{ conversationId: string }>;
    send(text: string): Promise<{ messageId: string }>;
    on(listener: () => void): () => void;
    dropConnection(ms: number): void;
    snapshot(): {
      messages: Array<{
        id: string;
        role: 'user' | 'assistant';
        text: string;
        complete?: boolean;
        counts?: {
          network: number;
          reconnects: number;
          sealed: number;
          duplicates: number;
        };
      }>;
    };
    close(): Promise<void>;
  };
  MemoryReplyStore: new () => unknown;
  MemoryConversationCache: new () => unknown;
  NetworkGate: new () => unknown;
  Typewriter: new (
    opts?: Record<string, unknown>
  ) => {
    update(
      text: string,
      opts?: { complete?: boolean; instant?: boolean }
    ): void;
    tick(time?: number): string;
    readonly text: string;
  };
}

interface ChunkStreamServerModule {
  createChatServer(opts?: Record<string, unknown>): {
    server: import('node:http').Server;
    service: { close(): void };
  };
}

async function startRealChunkStreamServer(opts?: Record<string, unknown>) {
  const { createChatServer } = require(
    CHUNK_STREAM_SERVER_ENTRY
  ) as ChunkStreamServerModule;
  const { server } = createChatServer({
    tokenDelayMs: 6,
    jitterMs: 0,
    heartbeatMs: 250,
    compressStreams: false,
    ...opts,
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}/`;
  const close = () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
    });

  return { baseUrl, close };
}

function InteropHarness({
  client,
}: {
  client: InstanceType<ChunkStreamChatModule['ChatClient']>;
}) {
  const dispatch = useChunkChatAction();
  const messagesStore = useChunkChatStore('messages');
  const stateStore = useChunkChatStore('connectionState');
  const messages = messagesStore.getValue();

  useEffect(() => {
    const off = client.on(() => {
      const snap = client.snapshot();
      const mapped: ChunkStreamChatStores['messages'] = snap.messages.map(
        (m) =>
          m.role === 'user'
            ? {
                id: m.id,
                role: 'user',
                text: m.text,
                createdAt: 0,
                status: 'confirmed',
              }
            : {
                id: m.id,
                role: 'assistant',
                replyTo: 'user',
                createdAt: 0,
                status: m.complete ? 'complete' : 'streaming',
                receivedText: m.text,
                displayedText: m.text,
                nextSequence: m.counts?.network ?? 0,
                origins: 'n'.repeat(m.counts?.network ?? 0),
                marks: [],
                counts: {
                  network: m.counts?.network ?? 0,
                  restored: 0,
                  gapFilled: 0,
                  refetched: 0,
                  duplicates: m.counts?.duplicates ?? 0,
                  reconnects: m.counts?.reconnects ?? 0,
                  sealed: m.counts?.sealed ?? 0,
                },
                toolCards: [],
                sealed: Boolean(m.complete),
                backlogGraphemes: 0,
                paceGraphemesPerSec: 60,
              }
      );
      messagesStore.setValue(mapped);
      const assistant = snap.messages.find((m) => m.role === 'assistant');
      stateStore.setValue(assistant?.complete ? 'complete' : 'streaming');
    });
    return off;
  }, [client, messagesStore, stateStore]);

  useChunkChatCommandHandler('sendPrompt', async ({ prompt }) => {
    await client.open();
    await client.send(prompt ?? 'default');
  });

  useChunkChatCommandHandler('triggerDisconnectResume', () => {
    client.dropConnection(45);
  });

  return (
    <div>
      <button
        type="button"
        data-testid="interop-send"
        onClick={() => void dispatch('sendPrompt', { prompt: 'Resume proof' })}
      >
        Send
      </button>
      <button
        type="button"
        data-testid="interop-drop"
        onClick={() => void dispatch('triggerDisconnectResume', undefined)}
      >
        Drop
      </button>
      <span data-testid="interop-count">{messages.length}</span>
    </div>
  );
}

describe.runIf(HAS_LOCAL_CHUNK_STREAM)(
  'Real chunk-stream <-> Context-Action Interop',
  () => {
    afterEach(() => {
      cleanup();
    });

    it('drives real chunk-stream HTTP/SSE ChatClient + Typewriter via @context-action/core ActionRegister', async () => {
      const chunkStream = require(
        CHUNK_STREAM_CHAT_ENTRY
      ) as ChunkStreamChatModule;
      const { baseUrl, close } = await startRealChunkStreamServer();

      const digest = async (bytes: Uint8Array) => {
        const hash = await globalThis.crypto.subtle.digest(
          'SHA-256',
          new Uint8Array(bytes)
        );
        return Array.from(new Uint8Array(hash), (b) =>
          b.toString(16).padStart(2, '0')
        ).join('');
      };

      const client = new chunkStream.ChatClient({
        transport: new chunkStream.HttpChatTransport(baseUrl),
        store: new chunkStream.MemoryReplyStore(),
        conversations: new chunkStream.MemoryConversationCache(),
        network: new chunkStream.NetworkGate(),
        digest,
      });

      const register = new ActionRegister<{
        sendChat: { text: string };
      }>({ name: 'ChunkStreamInteropCore' });

      const displayedSnapshots: string[] = [];
      let latestReply = '';
      let clientSubCleanup: (() => void) | undefined;

      register.register('sendChat', async ({ text }) => {
        await client.open();
        let now = 0;
        const typewriter = new chunkStream.Typewriter({
          baseRate: 120,
          now: () => now,
        });

        clientSubCleanup?.();
        clientSubCleanup = client.on(() => {
          const snap = client.snapshot();
          const assistant = snap.messages.find((m) => m.role === 'assistant');
          if (assistant) {
            typewriter.update(assistant.text, {
              complete: Boolean(assistant.complete),
            });
            now += 120;
            const visible = assistant.complete
              ? assistant.text
              : typewriter.tick(now);
            displayedSnapshots.push(visible);
            latestReply = assistant.text;
          }
        });

        await client.send(text);
        await expect
          .poll(
            () =>
              client.snapshot().messages.find((m) => m.role === 'assistant')
                ?.complete,
            { timeout: 4000 }
          )
          .toBe(true);
      });

      try {
        await register.dispatch('sendChat', {
          text: 'Hello real chunk-stream server from Context-Action',
        });

        const finalAssistant = client
          .snapshot()
          .messages.find((m) => m.role === 'assistant');

        expect(finalAssistant?.complete).toBe(true);
        expect(latestReply.length).toBeGreaterThan(20);
        expect(displayedSnapshots.length).toBeGreaterThan(1);
        expect(finalAssistant?.counts?.duplicates).toBe(0);
      } finally {
        clientSubCleanup?.();
        await client.close();
        await close();
      }
    });

    it('synchronizes real chunk-stream HTTP/SSE disconnect/resume with React Store updates', async () => {
      const chunkStream = require(
        CHUNK_STREAM_CHAT_ENTRY
      ) as ChunkStreamChatModule;
      const { baseUrl, close } = await startRealChunkStreamServer({
        tokenDelayMs: 12,
      });

      const digest = async (bytes: Uint8Array) => {
        const hash = await globalThis.crypto.subtle.digest(
          'SHA-256',
          new Uint8Array(bytes)
        );
        return Array.from(new Uint8Array(hash), (b) =>
          b.toString(16).padStart(2, '0')
        ).join('');
      };

      const client = new chunkStream.ChatClient({
        transport: new chunkStream.HttpChatTransport(baseUrl),
        store: new chunkStream.MemoryReplyStore(),
        conversations: new chunkStream.MemoryConversationCache(),
        network: new chunkStream.NetworkGate(),
        retry: { baseMs: 20, maxMs: 50 },
        digest,
      });

      try {
        render(
          <ChunkStreamChatActionProvider>
            <ChunkStreamChatStoreProvider>
              <InteropHarness client={client} />
            </ChunkStreamChatStoreProvider>
          </ChunkStreamChatActionProvider>
        );

        await act(async () => {
          screen.getByTestId('interop-send').click();
          await new Promise((r) => setTimeout(r, 45));
          screen.getByTestId('interop-drop').click();
        });

        await expect
          .poll(
            () =>
              client.snapshot().messages.find((m) => m.role === 'assistant')
                ?.complete,
            { timeout: 4000 }
          )
          .toBe(true);

        const finalAssistant = client
          .snapshot()
          .messages.find((m) => m.role === 'assistant');
        expect(finalAssistant?.counts?.reconnects).toBeGreaterThanOrEqual(1);
        expect(finalAssistant?.counts?.duplicates).toBe(0);
      } finally {
        await client.close();
        await close();
      }
    });

    it('connects example createHttpChunkStreamTransport directly to real chunk-stream chat-server SSE', async () => {
      const { baseUrl, close } = await startRealChunkStreamServer();
      const transport = createHttpChunkStreamTransport(baseUrl);
      const ac = new AbortController();

      try {
        const health = await transport.checkHealth(ac.signal);
        expect(health.ok).toBe(true);

        const cid = await transport.ensureConversation(40, ac.signal);
        const { messageId } = await transport.sendUserMessage({
          conversationId: cid,
          prompt: 'Verify live SSE bridge from example/',
          turnSeed: 1,
          chunkWindowMs: 40,
          signal: ac.signal,
        });

        let sealedText = '';
        let chunkCount = 0;

        for await (const evt of transport.streamReply({
          messageId,
          prompt: 'Verify live SSE bridge from example/',
          turnSeed: 1,
          fromSequence: 0,
          chunkWindowMs: 40,
          faults: {
            injectDuplicate: false,
            injectGap: false,
            injectCorrupt: false,
          },
          signal: ac.signal,
        })) {
          if (evt.type === 'chunk') chunkCount += 1;
          if (evt.type === 'sealed') sealedText = evt.fullText;
        }

        expect(chunkCount).toBeGreaterThan(0);
        expect(sealedText.length).toBeGreaterThan(20);
      } finally {
        await close();
      }
    });
  }
);
