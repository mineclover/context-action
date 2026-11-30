/**
 * @fileoverview Chunk-Stream x Context-Action Resilient AI Chat Showcase
 *
 * Combines optimistic UI turns, useActionGuard duplicate/empty-input protection,
 * Intl.Segmenter grapheme-safe streaming typewriter animation, disconnect/resume recovery,
 * inline @context-action/tool-protocol approval cards, and a live HTTP/SSE bridge to chunk-stream.
 */

import {
  ChunkStreamChatActionProvider,
  ChunkStreamChatRefProvider,
  ChunkStreamChatStoreProvider,
  ChunkStreamLayoutActionProvider,
} from './contexts/ChunkStreamChatContexts';
import { ChunkStreamChatHandlerRegistry } from './handlers/ChunkStreamChatHandlerRegistry';
import { ChunkStreamChatView } from './views/ChunkStreamChatView';

export function ChunkStreamChatPage({
  simulatorStepDelayMs,
  reconnectDelayOverrideMs,
}: {
  simulatorStepDelayMs?: number;
  reconnectDelayOverrideMs?: number;
} = {}) {
  return (
    <ChunkStreamChatActionProvider>
      <ChunkStreamLayoutActionProvider>
        <ChunkStreamChatStoreProvider>
          <ChunkStreamChatRefProvider>
            <ChunkStreamChatHandlerRegistry
              simulatorStepDelayMs={simulatorStepDelayMs}
              reconnectDelayOverrideMs={reconnectDelayOverrideMs}
            >
              <ChunkStreamChatView />
            </ChunkStreamChatHandlerRegistry>
          </ChunkStreamChatRefProvider>
        </ChunkStreamChatStoreProvider>
      </ChunkStreamLayoutActionProvider>
    </ChunkStreamChatActionProvider>
  );
}

export default ChunkStreamChatPage;
