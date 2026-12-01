export interface ScrollItem {
  id: string;
  title: string;
  content: string;
  color: string;
  timestamp: string;
  numericId: number;
  category: string;
  priority: number;
}

export type ScrollDirection = 'up' | 'down' | 'idle';
export type ActiveMotion = 'idle' | 'smooth' | 'auto';
export type ScrollSource = 'user' | 'programmatic';

export interface ScrollPositionPayload {
  scrollTop: number;
  scrollLeft: number;
  clientHeight: number;
  source: ScrollSource;
}

export interface ScrollData {
  scrollTop: number;
  scrollLeft: number;
  velocity: number;
  direction: ScrollDirection;
}

export interface VirtualizationState {
  startIndex: number;
  endIndex: number;
  visibleStartIndex: number;
  visibleEndIndex: number;
  visibleCount: number;
  renderedCount: number;
  itemHeight: number;
  containerHeight: number;
  totalHeight: number;
}

export interface GuardPolicy {
  scrollThrottleMs: number;
  autoLoadEnabled: boolean;
  loadCooldownMs: number;
}

export type GuardReason =
  | 'SCROLL_THROTTLED'
  | 'SCROLL_BOUNDARY_ALLOWED'
  | 'SCROLL_ALLOWED'
  | 'IN_FLIGHT_LOCK'
  | 'END_OF_FEED'
  | 'AUTO_LOAD_DISABLED'
  | 'COOLDOWN_ACTIVE'
  | 'LOAD_ALLOWED';

export interface GuardDecision {
  id: string;
  action: 'reportScroll' | 'requestLoadMore';
  outcome: 'allowed' | 'blocked';
  reason: GuardReason;
  detail: string;
  timestamp: number;
}

export interface ScrollMetrics {
  rawScrollEvents: number;
  allowedScrollEvents: number;
  blockedScrollEvents: number;
  loadAllowedCount: number;
  loadBlockedCount: number;
  maxScrollDepth: number;
  loadedPages: number;
  lastLoadDurationMs: number;
}

export const ROW_HEIGHT = 128;
export const ROW_GAP = 12;
export const OVERSCAN = 3;
export const DEFAULT_VIEWPORT_HEIGHT = 440;
export const INITIAL_ITEM_COUNT = 30;
export const ITEMS_PER_PAGE = 15;
export const MAX_PAGES = 10;
export const INFINITE_LOAD_THRESHOLD = 220;
export const DEFAULT_SCROLL_THROTTLE_MS = 16;
export const DEFAULT_LOAD_COOLDOWN_MS = 400;
export const VELOCITY_IDLE_MS = 160;
export const MAX_REASONABLE_VELOCITY = 12000;

export const categories = [
  'Architecture',
  'Pipeline',
  'Virtualizer',
  'Guard',
  'Metrics',
] as const;

export const priorityColors = [
  '#eff6ff',
  '#ecfeff',
  '#f0fdf4',
  '#fefce8',
  '#faf5ff',
] as const;

const BASE_TIMESTAMP_MS = Date.UTC(2026, 10, 27, 9, 0, 0);

export const initialScrollData: ScrollData = {
  scrollTop: 0,
  scrollLeft: 0,
  velocity: 0,
  direction: 'idle',
};

export const initialGuardPolicy: GuardPolicy = {
  scrollThrottleMs: DEFAULT_SCROLL_THROTTLE_MS,
  autoLoadEnabled: true,
  loadCooldownMs: DEFAULT_LOAD_COOLDOWN_MS,
};

export function generateScrollContent(
  page: number,
  itemsPerPage = ITEMS_PER_PAGE,
  startId = 0
): ScrollItem[] {
  return Array.from({ length: itemsPerPage }, (_, index) => {
    const id = startId + index + 1;
    const category = categories[(id - 1 + page) % categories.length]!;
    const priority = (id * 3 + page) % priorityColors.length;
    const daysOffset = (id * 7) % 30;
    const timestamp = new Date(BASE_TIMESTAMP_MS - daysOffset * 86400000)
      .toISOString()
      .split('T')[0]!;

    return {
      id: `scroll-item-${id}`,
      title: `${category} Item #${id}`,
      content: `${id}번 항목 · 고정 높이(${ROW_HEIGHT}px) 절대 좌표 슬롯에 렌더링되는 결정적 피드 데이터입니다. 스크롤 가드와 가상화 범위를 실시간으로 검증합니다.`,
      color: priorityColors[priority]!,
      timestamp,
      numericId: id,
      category,
      priority,
    };
  });
}

export function calculateVirtualization(
  scrollTop: number,
  containerHeight: number,
  itemHeight: number,
  contentLength: number,
  overscan = OVERSCAN
): VirtualizationState {
  const safeItemHeight = Math.max(1, itemHeight);
  const safeViewportHeight = Math.max(safeItemHeight, containerHeight);
  const totalHeight = Math.max(0, contentLength * safeItemHeight);

  if (contentLength <= 0) {
    return {
      startIndex: 0,
      endIndex: 0,
      visibleStartIndex: 0,
      visibleEndIndex: 0,
      visibleCount: 0,
      renderedCount: 0,
      itemHeight: safeItemHeight,
      containerHeight: safeViewportHeight,
      totalHeight: 0,
    };
  }

  const maxScroll = Math.max(0, totalHeight - safeViewportHeight);
  const clampedScrollTop = Math.min(Math.max(0, scrollTop), maxScroll);

  const visibleStartIndex = Math.min(
    contentLength - 1,
    Math.floor(clampedScrollTop / safeItemHeight)
  );
  const visibleEndIndex = Math.min(
    contentLength,
    Math.ceil((clampedScrollTop + safeViewportHeight) / safeItemHeight)
  );

  const startIndex = Math.max(0, visibleStartIndex - overscan);
  const endIndex = Math.min(contentLength, visibleEndIndex + overscan);

  return {
    startIndex,
    endIndex,
    visibleStartIndex,
    visibleEndIndex,
    visibleCount: Math.max(0, visibleEndIndex - visibleStartIndex),
    renderedCount: Math.max(0, endIndex - startIndex),
    itemHeight: safeItemHeight,
    containerHeight: safeViewportHeight,
    totalHeight,
  };
}

export const initialVirtualization: VirtualizationState =
  calculateVirtualization(
    0,
    DEFAULT_VIEWPORT_HEIGHT,
    ROW_HEIGHT,
    INITIAL_ITEM_COUNT
  );

export function createInitialScrollMetrics(): ScrollMetrics {
  return {
    rawScrollEvents: 0,
    allowedScrollEvents: 0,
    blockedScrollEvents: 0,
    loadAllowedCount: 0,
    loadBlockedCount: 0,
    maxScrollDepth: 0,
    loadedPages: 1,
    lastLoadDurationMs: 0,
  };
}

export function calculateScrollPercentage(
  scrollTop: number,
  totalHeight: number,
  containerHeight: number
): number {
  const maxScroll = totalHeight - containerHeight;
  if (maxScroll <= 0) return 0;
  const ratio = Math.min(1, Math.max(0, scrollTop / maxScroll));
  return Math.round(ratio * 100);
}

export function deriveScrollTelemetry(
  scrollTop: number,
  scrollLeft: number,
  lastScrollTop: number,
  lastScrollTime: number,
  prevVelocity: number,
  now: number
): {
  data: ScrollData;
  lastScrollTop: number;
  lastScrollTime: number;
} {
  const deltaY = scrollTop - lastScrollTop;
  const direction: ScrollDirection =
    deltaY > 0.5 ? 'down' : deltaY < -0.5 ? 'up' : 'idle';

  if (lastScrollTime <= 0) {
    return {
      data: {
        scrollTop,
        scrollLeft,
        velocity: 0,
        direction,
      },
      lastScrollTop: scrollTop,
      lastScrollTime: now,
    };
  }

  const dtSec = Math.max(now - lastScrollTime, 16) / 1000;
  const instantVelocity = Math.min(
    MAX_REASONABLE_VELOCITY,
    Math.abs(deltaY) / dtSec
  );
  const smoothedVelocity = Math.round(
    instantVelocity * 0.65 + prevVelocity * 0.35
  );

  return {
    data: {
      scrollTop,
      scrollLeft,
      velocity: direction === 'idle' ? 0 : smoothedVelocity,
      direction,
    },
    lastScrollTop: scrollTop,
    lastScrollTime: now,
  };
}

export function calculateSavedDomRatio(
  totalItems: number,
  renderedItems: number
): number {
  if (totalItems <= 0) return 0;
  return Math.max(
    0,
    Math.min(100, Math.round(((totalItems - renderedItems) / totalItems) * 100))
  );
}

export function calculateGuardBlockRate(
  blockedCount: number,
  totalCount: number
): number {
  if (totalCount <= 0) return 0;
  return Math.min(100, Math.round((blockedCount / totalCount) * 100));
}

export function appendGuardDecision(
  decisions: GuardDecision[],
  next: GuardDecision,
  maxEntries = 8
): GuardDecision[] {
  return [next, ...decisions].slice(0, maxEntries);
}
