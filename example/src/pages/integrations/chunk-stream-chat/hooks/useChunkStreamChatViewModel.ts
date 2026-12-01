import { useStoreValue } from '@context-action/react';
import { useMemo } from 'react';
import { useChunkChatStore } from '../contexts/ChunkStreamChatContexts';

export function useChunkStreamChatViewModel() {
  const messages = useStoreValue(useChunkChatStore('messages')) || [];
  const draftText = useStoreValue(useChunkChatStore('draftText')) || '';
  const transportMode = useStoreValue(useChunkChatStore('transportMode'));
  const revealMode = useStoreValue(useChunkChatStore('revealMode'));
  const connectionState = useStoreValue(useChunkChatStore('connectionState'));
  const activeAssistantId = useStoreValue(
    useChunkChatStore('activeAssistantId')
  );
  const streamConfig = useStoreValue(useChunkChatStore('streamConfig'));
  const faultConfig = useStoreValue(useChunkChatStore('faultConfig'));
  const guardTrace = useStoreValue(useChunkChatStore('guardTrace')) || [];
  const toolObservations =
    useStoreValue(useChunkChatStore('toolObservations')) || [];
  const liveServerStatus = useStoreValue(useChunkChatStore('liveServerStatus'));
  const autoScrollPinned = useStoreValue(useChunkChatStore('autoScrollPinned'));

  const summary = useMemo(() => {
    let totalChunks = 0;
    let recoveredChunks = 0;
    let ignoredDuplicates = 0;
    let reconnectCount = 0;
    let sealedCount = 0;
    let hasUserPrompt = false;
    let pendingApprovals = 0;
    let completedTools = 0;
    let deniedTools = 0;

    for (const msg of messages) {
      if (msg.role === 'user') {
        hasUserPrompt = true;
        continue;
      }
      totalChunks += msg.nextSequence;
      recoveredChunks +=
        msg.counts.restored + msg.counts.gapFilled + msg.counts.refetched;
      ignoredDuplicates += msg.counts.duplicates;
      reconnectCount += msg.counts.reconnects;
      if (msg.sealed) sealedCount += 1;
      for (const card of msg.toolCards) {
        if (card.status === 'pending-approval') pendingApprovals += 1;
        else if (card.status === 'completed') completedTools += 1;
        else if (card.status === 'denied') deniedTools += 1;
      }
    }

    const blockedGuards = guardTrace.filter(
      (entry) => entry.outcome === 'blocked'
    ).length;

    return {
      totalChunks,
      recoveredChunks,
      ignoredDuplicates,
      reconnectCount,
      sealedCount,
      hasUserPrompt,
      blockedGuards,
      pendingApprovals,
      completedTools,
      deniedTools,
    };
  }, [guardTrace, messages]);

  const isStreaming =
    activeAssistantId !== null &&
    (connectionState === 'optimistic' ||
      connectionState === 'connecting' ||
      connectionState === 'streaming' ||
      connectionState === 'reconnecting');

  return {
    messages,
    draftText,
    transportMode,
    revealMode,
    connectionState,
    activeAssistantId,
    isStreaming,
    streamConfig,
    faultConfig,
    guardTrace,
    toolObservations,
    liveServerStatus,
    autoScrollPinned,
    summary,
  };
}
