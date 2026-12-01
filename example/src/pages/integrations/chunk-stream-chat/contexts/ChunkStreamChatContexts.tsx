import type { ActionPayloadMap } from '@context-action/core';
import { createActionContext, createStoreContext } from '@context-action/react';
import { createRefContext } from '@context-action/react/refs';
import type {
  ChatStreamMessage,
  FaultConfig,
  GuardTraceEntry,
  LiveServerStatus,
  RevealMode,
  StreamConfig,
  StreamConnectionState,
  StreamTransportMode,
} from '../business/chunk-stream-chat-rules';
import {
  INITIAL_FAULT_CONFIG,
  INITIAL_LIVE_SERVER_STATUS,
  INITIAL_STREAM_CONFIG,
} from '../business/chunk-stream-chat-rules';

export interface ChunkStreamChatActions extends ActionPayloadMap {
  sendPrompt: { prompt?: string };
  retryFailedTurn: { userId: string };
  rollbackFailedTurn: { userId: string };
  stopStreaming: undefined;
  regenerateLastReply: undefined;
  triggerDisconnectResume: undefined;
  approveToolCall: { callId: string; approvalId?: string };
  denyToolCall: { callId: string; approvalId?: string };
  approveAllToolCalls: { assistantId: string };
  denyAllToolCalls: { assistantId: string };
  updateStreamConfig: Partial<StreamConfig>;
  updateFaultConfig: Partial<FaultConfig>;
  switchTransportMode: { mode: StreamTransportMode };
  checkLiveServer: undefined;
  clearConversation: undefined;
}

export interface ChunkStreamLayoutActions extends ActionPayloadMap {
  setDraftText: { text: string };
  setRevealMode: { mode: RevealMode };
  setAutoScrollPinned: { pinned: boolean };
  scrollToBottom: undefined;
}

export interface ChunkStreamChatStores {
  messages: ChatStreamMessage[];
  draftText: string;
  transportMode: StreamTransportMode;
  revealMode: RevealMode;
  connectionState: StreamConnectionState;
  activeAssistantId: string | null;
  streamConfig: StreamConfig;
  faultConfig: FaultConfig;
  guardTrace: GuardTraceEntry[];
  toolObservations: string[];
  liveServerStatus: LiveServerStatus;
  autoScrollPinned: boolean;
}

export interface ChunkStreamChatRefs {
  viewport: HTMLDivElement;
  composer: HTMLTextAreaElement;
}

export const {
  Provider: ChunkStreamChatActionProvider,
  useActionDispatch: useChunkChatAction,
  useActionGuard: useChunkChatActionGuard,
  useActionCommandHandler: useChunkChatCommandHandler,
  useActionObserver: useChunkChatActionObserver,
} = createActionContext<ChunkStreamChatActions>('ChunkStreamChat');

export const {
  Provider: ChunkStreamLayoutActionProvider,
  useActionDispatch: useChunkChatLayoutAction,
  useActionCommandHandler: useChunkChatLayoutCommandHandler,
} = createActionContext<ChunkStreamLayoutActions>('ChunkStreamChatLayout');

export const {
  Provider: ChunkStreamChatStoreProvider,
  useStore: useChunkChatStore,
} = createStoreContext<ChunkStreamChatStores>('ChunkStreamChat', {
  messages: {
    initialValue: [],
    strategy: 'reference',
    description:
      'Optimistic user & chunk-streamed assistant conversation feed.',
  },
  draftText: {
    initialValue: '',
    description: 'Composer textarea draft.',
  },
  transportMode: {
    initialValue: 'simulator',
    description: 'Built-in simulator vs live chunk-stream HTTP/SSE bridge.',
  },
  revealMode: {
    initialValue: 'typing',
    description: 'Grapheme-safe Typewriter vs instant chunk reveal.',
  },
  connectionState: {
    initialValue: 'idle',
    description: 'Current turn lifecycle and stream connection state.',
  },
  activeAssistantId: {
    initialValue: null,
    description: 'ID of the assistant message currently streaming.',
  },
  streamConfig: {
    initialValue: INITIAL_STREAM_CONFIG,
    strategy: 'shallow',
    description:
      'chunkWindowMs, reconnect delay, and simulated send-failure toggle.',
  },
  faultConfig: {
    initialValue: INITIAL_FAULT_CONFIG,
    strategy: 'shallow',
    description: 'Duplicate, gap, and SHA-256 corrupt fault injectors.',
  },
  guardTrace: {
    initialValue: [],
    strategy: 'reference',
    description: 'Action Guard allow/abort and stream resume events.',
  },
  toolObservations: {
    initialValue: [],
    strategy: 'reference',
    description:
      'Redacted @context-action/tool-protocol observation summaries.',
  },
  liveServerStatus: {
    initialValue: INITIAL_LIVE_SERVER_STATUS,
    strategy: 'shallow',
    description:
      'Reachability state for local chunk-stream 127.0.0.1:4180 server.',
  },
  autoScrollPinned: {
    initialValue: true,
    description: 'Whether viewport auto-follows incoming streamed tokens.',
  },
});

export const {
  Provider: ChunkStreamChatRefProvider,
  useRefHandler: useChunkChatRef,
} = createRefContext<ChunkStreamChatRefs>('ChunkStreamChatRefs');

export type {
  AssistantChatMessage,
  ChatStreamMessage,
  ChunkOrigin,
  FaultConfig,
  GuardTraceEntry,
  LiveServerStatus,
  RevealMode,
  StreamConfig,
  StreamConnectionState,
  StreamTransportMode,
  TimelineMark,
  ToolCallCard,
  ToolCategory,
  ToolName,
  ToolRiskLevel,
  UserChatMessage,
} from '../business/chunk-stream-chat-rules';
