import { useCallback, useMemo } from 'react';
import {
  type FaultConfig,
  type RevealMode,
  type StreamConfig,
  type StreamTransportMode,
  useChunkChatAction,
  useChunkChatLayoutAction,
} from '../contexts/ChunkStreamChatContexts';

export function useChunkStreamChatActions() {
  const dispatchBusiness = useChunkChatAction();
  const dispatchLayout = useChunkChatLayoutAction();

  const sendPrompt = useCallback(
    (prompt?: string) => dispatchBusiness('sendPrompt', { prompt }),
    [dispatchBusiness]
  );

  const retryFailedTurn = useCallback(
    (userId: string) => dispatchBusiness('retryFailedTurn', { userId }),
    [dispatchBusiness]
  );

  const rollbackFailedTurn = useCallback(
    (userId: string) => dispatchBusiness('rollbackFailedTurn', { userId }),
    [dispatchBusiness]
  );

  const stopStreaming = useCallback(
    () => dispatchBusiness('stopStreaming', undefined),
    [dispatchBusiness]
  );

  const regenerateLastReply = useCallback(
    () => dispatchBusiness('regenerateLastReply', undefined),
    [dispatchBusiness]
  );

  const triggerDisconnectResume = useCallback(
    () => dispatchBusiness('triggerDisconnectResume', undefined),
    [dispatchBusiness]
  );

  const approveToolCall = useCallback(
    (callId: string, approvalId?: string) =>
      dispatchBusiness('approveToolCall', { callId, approvalId }),
    [dispatchBusiness]
  );

  const denyToolCall = useCallback(
    (callId: string, approvalId?: string) =>
      dispatchBusiness('denyToolCall', { callId, approvalId }),
    [dispatchBusiness]
  );

  const approveAllToolCalls = useCallback(
    (assistantId: string) =>
      dispatchBusiness('approveAllToolCalls', { assistantId }),
    [dispatchBusiness]
  );

  const denyAllToolCalls = useCallback(
    (assistantId: string) =>
      dispatchBusiness('denyAllToolCalls', { assistantId }),
    [dispatchBusiness]
  );

  const updateStreamConfig = useCallback(
    (patch: Partial<StreamConfig>) =>
      dispatchBusiness('updateStreamConfig', patch),
    [dispatchBusiness]
  );

  const updateFaultConfig = useCallback(
    (patch: Partial<FaultConfig>) =>
      dispatchBusiness('updateFaultConfig', patch),
    [dispatchBusiness]
  );

  const switchTransportMode = useCallback(
    (mode: StreamTransportMode) =>
      dispatchBusiness('switchTransportMode', { mode }),
    [dispatchBusiness]
  );

  const checkLiveServer = useCallback(
    () => dispatchBusiness('checkLiveServer', undefined),
    [dispatchBusiness]
  );

  const clearConversation = useCallback(
    () => dispatchBusiness('clearConversation', undefined),
    [dispatchBusiness]
  );

  const setDraftText = useCallback(
    (text: string) => dispatchLayout('setDraftText', { text }),
    [dispatchLayout]
  );

  const setRevealMode = useCallback(
    (mode: RevealMode) => dispatchLayout('setRevealMode', { mode }),
    [dispatchLayout]
  );

  const setAutoScrollPinned = useCallback(
    (pinned: boolean) => dispatchLayout('setAutoScrollPinned', { pinned }),
    [dispatchLayout]
  );

  const scrollToBottom = useCallback(
    () => dispatchLayout('scrollToBottom', undefined),
    [dispatchLayout]
  );

  return useMemo(
    () => ({
      sendPrompt,
      retryFailedTurn,
      rollbackFailedTurn,
      stopStreaming,
      regenerateLastReply,
      triggerDisconnectResume,
      approveToolCall,
      denyToolCall,
      approveAllToolCalls,
      denyAllToolCalls,
      updateStreamConfig,
      updateFaultConfig,
      switchTransportMode,
      checkLiveServer,
      clearConversation,
      setDraftText,
      setRevealMode,
      setAutoScrollPinned,
      scrollToBottom,
    }),
    [
      approveAllToolCalls,
      approveToolCall,
      checkLiveServer,
      clearConversation,
      denyAllToolCalls,
      denyToolCall,
      regenerateLastReply,
      retryFailedTurn,
      rollbackFailedTurn,
      scrollToBottom,
      sendPrompt,
      setAutoScrollPinned,
      setDraftText,
      setRevealMode,
      stopStreaming,
      switchTransportMode,
      triggerDisconnectResume,
      updateFaultConfig,
      updateStreamConfig,
    ]
  );
}
