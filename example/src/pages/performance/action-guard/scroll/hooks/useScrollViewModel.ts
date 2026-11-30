import { useStoreValue } from '@context-action/react';
import { useMemo } from 'react';
import {
  calculateGuardBlockRate,
  calculateSavedDomRatio,
  calculateScrollPercentage,
  DEFAULT_VIEWPORT_HEIGHT,
  ITEMS_PER_PAGE,
  MAX_PAGES,
  ROW_GAP,
  ROW_HEIGHT,
} from '../business/scroll-rules';
import { useScrollStore } from '../contexts/ScrollContexts';

export function useScrollViewModel() {
  const scrollData = useStoreValue(useScrollStore('scrollData'));
  const content = useStoreValue(useScrollStore('content')) || [];
  const loading = useStoreValue(useScrollStore('loading'));
  const currentPage = useStoreValue(useScrollStore('currentPage'));
  const autoScrolling = useStoreValue(useScrollStore('autoScrolling'));
  const scrollSpeed = useStoreValue(useScrollStore('scrollSpeed'));
  const activeMotion = useStoreValue(useScrollStore('activeMotion'));
  const virtualization = useStoreValue(useScrollStore('virtualization'));
  const guardPolicy = useStoreValue(useScrollStore('guardPolicy'));
  const guardDecisions = useStoreValue(useScrollStore('guardDecisions')) || [];
  const metrics = useStoreValue(useScrollStore('metrics'));

  const renderedItems = useMemo(
    () =>
      content
        .slice(virtualization.startIndex, virtualization.endIndex)
        .map((item, offset) => {
          const absoluteIndex = virtualization.startIndex + offset;
          return {
            item,
            absoluteIndex,
            slotTop: absoluteIndex * ROW_HEIGHT,
            cardTop: absoluteIndex * ROW_HEIGHT + ROW_GAP / 2,
            cardHeight: ROW_HEIGHT - ROW_GAP,
          };
        }),
    [content, virtualization.endIndex, virtualization.startIndex]
  );

  const scrollPercentage = useMemo(
    () =>
      calculateScrollPercentage(
        scrollData.scrollTop,
        virtualization.totalHeight,
        virtualization.containerHeight
      ),
    [
      scrollData.scrollTop,
      virtualization.containerHeight,
      virtualization.totalHeight,
    ]
  );

  const savedDomRatio = useMemo(
    () => calculateSavedDomRatio(content.length, renderedItems.length),
    [content.length, renderedItems.length]
  );

  const guardBlockRate = useMemo(
    () =>
      calculateGuardBlockRate(
        metrics.blockedScrollEvents,
        metrics.rawScrollEvents
      ),
    [metrics.blockedScrollEvents, metrics.rawScrollEvents]
  );

  return {
    scrollData,
    content,
    renderedItems,
    loading,
    currentPage,
    maxPages: MAX_PAGES,
    itemsPerPage: ITEMS_PER_PAGE,
    rowHeight: ROW_HEIGHT,
    rowGap: ROW_GAP,
    defaultViewportHeight: DEFAULT_VIEWPORT_HEIGHT,
    hasMore: currentPage + 1 < MAX_PAGES,
    autoScrolling,
    scrollSpeed,
    activeMotion,
    virtualization,
    guardPolicy,
    guardDecisions,
    metrics,
    scrollPercentage,
    savedDomRatio,
    guardBlockRate,
  };
}
