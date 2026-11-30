import type { ActionPayloadMap } from '@context-action/core';
import { createActionContext, createStoreContext } from '@context-action/react';
import { createRefContext } from '@context-action/react/refs';
import type {
  ActiveMotion,
  GuardDecision,
  GuardPolicy,
  ScrollData,
  ScrollItem,
  ScrollMetrics,
  ScrollPositionPayload,
  VirtualizationState,
} from '../business/scroll-rules';
import {
  createInitialScrollMetrics,
  generateScrollContent,
  INITIAL_ITEM_COUNT,
  initialGuardPolicy,
  initialScrollData,
  initialVirtualization,
} from '../business/scroll-rules';

export interface ScrollActions extends ActionPayloadMap {
  reportScroll: ScrollPositionPayload;
  requestLoadMore: { trigger: 'auto' | 'manual'; itemsPerPage?: number };
  smoothScrollTo: { target: number };
  scrollToPreset: { preset: 'top' | 'middle' | 'bottom' };
  setAutoScroll: { enabled: boolean; speed?: number };
  updateGuardPolicy: Partial<GuardPolicy>;
  cancelActiveMotion: { reason: 'user-input' | 'manual' };
  resetScroll: undefined;
}

export interface ScrollStores {
  scrollData: ScrollData;
  content: ScrollItem[];
  loading: boolean;
  currentPage: number;
  autoScrolling: boolean;
  scrollSpeed: number;
  activeMotion: ActiveMotion;
  virtualization: VirtualizationState;
  guardPolicy: GuardPolicy;
  guardDecisions: GuardDecision[];
  metrics: ScrollMetrics;
}

export interface ScrollRefs {
  container: HTMLDivElement;
}

export const {
  Provider: ScrollActionProvider,
  useActionDispatch: useScrollAction,
  useActionGuard: useScrollActionGuard,
  useActionCommandHandler: useScrollCommandHandler,
  useActionObserver: useScrollActionObserver,
} = createActionContext<ScrollActions>('AdvancedScroll');

export const { Provider: ScrollStoreProvider, useStore: useScrollStore } =
  createStoreContext<ScrollStores>('AdvancedScroll', {
    scrollData: {
      initialValue: initialScrollData,
      strategy: 'shallow',
      description: 'Latest scroll offset, smoothed velocity, and direction.',
    },
    content: {
      initialValue: generateScrollContent(0, INITIAL_ITEM_COUNT, 0),
      strategy: 'reference',
      description: 'Deterministic item feed backing the fixed-row virtualizer.',
    },
    loading: {
      initialValue: false,
      description: 'Single-flight lock state while fetching the next page.',
    },
    currentPage: {
      initialValue: 0,
      description: 'Zero-based index of the latest loaded page.',
    },
    autoScrolling: {
      initialValue: false,
      description: 'Whether the 60fps auto-scroll loop is active.',
    },
    scrollSpeed: {
      initialValue: 4,
      description: 'Auto-scroll pixels advanced per animation tick.',
    },
    activeMotion: {
      initialValue: 'idle',
      description: 'Currently active programmatic scroll motion.',
    },
    virtualization: {
      initialValue: initialVirtualization,
      strategy: 'shallow',
      description: 'Overscanned render window and exact total virtual height.',
    },
    guardPolicy: {
      initialValue: initialGuardPolicy,
      strategy: 'shallow',
      description: 'Configurable scroll throttle and feed-load guard policy.',
    },
    guardDecisions: {
      initialValue: [],
      strategy: 'reference',
      description: 'Recent Action Guard allow/abort trace records.',
    },
    metrics: {
      initialValue: createInitialScrollMetrics(),
      strategy: 'shallow',
      description: 'Measured scroll guard, DOM savings, and page load metrics.',
    },
  });

export const { Provider: ScrollRefProvider, useRefHandler: useScrollRef } =
  createRefContext<ScrollRefs>('AdvancedScrollRefs');

export type {
  ActiveMotion,
  GuardDecision,
  GuardPolicy,
  GuardReason,
  ScrollData,
  ScrollDirection,
  ScrollItem,
  ScrollMetrics,
  ScrollPositionPayload,
  VirtualizationState,
} from '../business/scroll-rules';
