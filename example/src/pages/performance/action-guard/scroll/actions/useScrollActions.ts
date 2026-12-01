import { useCallback, useMemo } from 'react';
import type {
  GuardPolicy,
  ScrollPositionPayload,
} from '../business/scroll-rules';
import { useScrollAction } from '../contexts/ScrollContexts';

export function useScrollActions() {
  const dispatch = useScrollAction();

  const reportScroll = useCallback(
    (payload: ScrollPositionPayload) => dispatch('reportScroll', payload),
    [dispatch]
  );

  const requestLoadMore = useCallback(
    (trigger: 'auto' | 'manual', itemsPerPage?: number) =>
      dispatch('requestLoadMore', { trigger, itemsPerPage }),
    [dispatch]
  );

  const smoothScrollTo = useCallback(
    (target: number) => dispatch('smoothScrollTo', { target }),
    [dispatch]
  );

  const scrollToPreset = useCallback(
    (preset: 'top' | 'middle' | 'bottom') =>
      dispatch('scrollToPreset', { preset }),
    [dispatch]
  );

  const setAutoScroll = useCallback(
    (enabled: boolean, speed?: number) =>
      dispatch('setAutoScroll', { enabled, speed }),
    [dispatch]
  );

  const updateGuardPolicy = useCallback(
    (patch: Partial<GuardPolicy>) => dispatch('updateGuardPolicy', patch),
    [dispatch]
  );

  const cancelActiveMotion = useCallback(
    (reason: 'user-input' | 'manual') =>
      dispatch('cancelActiveMotion', { reason }),
    [dispatch]
  );

  const resetScroll = useCallback(
    () => dispatch('resetScroll', undefined),
    [dispatch]
  );

  return useMemo(
    () => ({
      reportScroll,
      requestLoadMore,
      smoothScrollTo,
      scrollToPreset,
      setAutoScroll,
      updateGuardPolicy,
      cancelActiveMotion,
      resetScroll,
    }),
    [
      cancelActiveMotion,
      reportScroll,
      requestLoadMore,
      resetScroll,
      scrollToPreset,
      setAutoScroll,
      smoothScrollTo,
      updateGuardPolicy,
    ]
  );
}
