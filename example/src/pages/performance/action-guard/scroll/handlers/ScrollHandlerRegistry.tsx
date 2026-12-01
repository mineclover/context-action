import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import {
  appendGuardDecision,
  calculateVirtualization,
  createInitialScrollMetrics,
  DEFAULT_VIEWPORT_HEIGHT,
  deriveScrollTelemetry,
  generateScrollContent,
  INFINITE_LOAD_THRESHOLD,
  INITIAL_ITEM_COUNT,
  ITEMS_PER_PAGE,
  initialGuardPolicy,
  initialScrollData,
  initialVirtualization,
  MAX_PAGES,
  ROW_HEIGHT,
  VELOCITY_IDLE_MS,
} from '../business/scroll-rules';
import {
  useScrollAction,
  useScrollActionGuard,
  useScrollActionObserver,
  useScrollCommandHandler,
  useScrollRef,
  useScrollStore,
} from '../contexts/ScrollContexts';

export function ScrollHandlerRegistry({
  children,
  loadDelayMs = 450,
}: {
  children: React.ReactNode;
  loadDelayMs?: number;
}) {
  const dispatch = useScrollAction();
  const containerRef = useScrollRef('container');

  const scrollDataStore = useScrollStore('scrollData');
  const contentStore = useScrollStore('content');
  const loadingStore = useScrollStore('loading');
  const currentPageStore = useScrollStore('currentPage');
  const autoScrollingStore = useScrollStore('autoScrolling');
  const scrollSpeedStore = useScrollStore('scrollSpeed');
  const activeMotionStore = useScrollStore('activeMotion');
  const virtualizationStore = useScrollStore('virtualization');
  const guardPolicyStore = useScrollStore('guardPolicy');
  const guardDecisionsStore = useScrollStore('guardDecisions');
  const metricsStore = useScrollStore('metrics');

  const mountedRef = useRef(true);
  const loadGenerationRef = useRef(0);
  const lastAllowedScrollTimeRef = useRef(0);
  const lastThrottleLogTimeRef = useRef(0);
  const lastTelemetryTimeRef = useRef(0);
  const lastScrollTopRef = useRef(0);
  const lastLoadFinishedAtRef = useRef(0);
  const decisionCounterRef = useRef(0);

  const smoothRafIdRef = useRef<number | null>(null);
  const autoScrollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(
    null
  );
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const recordDecision = useCallback(
    (
      action: 'reportScroll' | 'requestLoadMore',
      outcome: 'allowed' | 'blocked',
      reason:
        | 'SCROLL_THROTTLED'
        | 'SCROLL_BOUNDARY_ALLOWED'
        | 'SCROLL_ALLOWED'
        | 'IN_FLIGHT_LOCK'
        | 'END_OF_FEED'
        | 'AUTO_LOAD_DISABLED'
        | 'COOLDOWN_ACTIVE'
        | 'LOAD_ALLOWED',
      detail: string,
      now = Date.now()
    ) => {
      decisionCounterRef.current += 1;
      guardDecisionsStore.setValue(
        appendGuardDecision(guardDecisionsStore.getValue(), {
          id: `decision-${decisionCounterRef.current}`,
          action,
          outcome,
          reason,
          detail,
          timestamp: now,
        })
      );
    },
    [guardDecisionsStore]
  );

  const cancelSmoothAnimation = useCallback(() => {
    if (smoothRafIdRef.current !== null) {
      cancelAnimationFrame(smoothRafIdRef.current);
      smoothRafIdRef.current = null;
    }
  }, []);

  const stopAutoScrollLoop = useCallback(() => {
    if (autoScrollIntervalRef.current !== null) {
      clearInterval(autoScrollIntervalRef.current);
      autoScrollIntervalRef.current = null;
    }
  }, []);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadGenerationRef.current += 1;
      cancelSmoothAnimation();
      stopAutoScrollLoop();
      clearIdleTimer();
    };
  }, [cancelSmoothAnimation, clearIdleTimer, stopAutoScrollLoop]);

  // Guard (Priority 100): Throttle high-frequency scroll dispatches while letting boundaries through
  useScrollActionGuard(
    'reportScroll',
    useCallback(
      (payload, controller) => {
        const now = Date.now();
        const metrics = metricsStore.getValue();
        const policy = guardPolicyStore.getValue();
        const virtualization = virtualizationStore.getValue();
        const maxScroll = Math.max(
          0,
          virtualization.totalHeight - payload.clientHeight
        );
        const isBoundary =
          payload.scrollTop <= 1 ||
          (maxScroll > 0 && payload.scrollTop >= maxScroll - 2);

        const elapsed = now - lastAllowedScrollTimeRef.current;
        if (
          !isBoundary &&
          payload.source !== 'programmatic' &&
          policy.scrollThrottleMs > 0 &&
          lastAllowedScrollTimeRef.current > 0 &&
          elapsed < policy.scrollThrottleMs
        ) {
          metricsStore.setValue({
            ...metrics,
            rawScrollEvents: metrics.rawScrollEvents + 1,
            blockedScrollEvents: metrics.blockedScrollEvents + 1,
          });
          if (now - lastThrottleLogTimeRef.current >= 250) {
            lastThrottleLogTimeRef.current = now;
            recordDecision(
              'reportScroll',
              'blocked',
              'SCROLL_THROTTLED',
              `${elapsed}ms < ${policy.scrollThrottleMs}ms throttle window`,
              now
            );
          }
          controller.abort('SCROLL_THROTTLED');
          return;
        }

        metricsStore.setValue({
          ...metrics,
          rawScrollEvents: metrics.rawScrollEvents + 1,
        });
      },
      [guardPolicyStore, metricsStore, recordDecision, virtualizationStore]
    )
  );

  // Command (Priority 50): Commit telemetry, fixed-height virtualization window, idle decay, and auto-load check
  useScrollCommandHandler(
    'reportScroll',
    useCallback(
      (payload) => {
        const now = Date.now();
        lastAllowedScrollTimeRef.current = now;

        const currentData = scrollDataStore.getValue();
        const telemetry = deriveScrollTelemetry(
          payload.scrollTop,
          payload.scrollLeft,
          lastScrollTopRef.current,
          lastTelemetryTimeRef.current,
          currentData.velocity,
          now
        );
        lastScrollTopRef.current = telemetry.lastScrollTop;
        lastTelemetryTimeRef.current = telemetry.lastScrollTime;
        scrollDataStore.setValue(telemetry.data);

        const contentLength = contentStore.getValue().length;
        const nextVirtualization = calculateVirtualization(
          payload.scrollTop,
          payload.clientHeight || DEFAULT_VIEWPORT_HEIGHT,
          ROW_HEIGHT,
          contentLength
        );
        virtualizationStore.setValue(nextVirtualization);

        const metrics = metricsStore.getValue();
        metricsStore.setValue({
          ...metrics,
          allowedScrollEvents: metrics.allowedScrollEvents + 1,
          maxScrollDepth: Math.max(metrics.maxScrollDepth, payload.scrollTop),
        });

        clearIdleTimer();
        idleTimerRef.current = setTimeout(() => {
          if (!mountedRef.current) return;
          const latest = scrollDataStore.getValue();
          if (latest.velocity !== 0 || latest.direction !== 'idle') {
            scrollDataStore.setValue({
              ...latest,
              velocity: 0,
              direction: 'idle',
            });
          }
        }, VELOCITY_IDLE_MS);

        const policy = guardPolicyStore.getValue();
        const remaining =
          nextVirtualization.totalHeight -
          payload.scrollTop -
          nextVirtualization.containerHeight;

        if (
          policy.autoLoadEnabled &&
          contentLength > 0 &&
          remaining <= INFINITE_LOAD_THRESHOLD &&
          !loadingStore.getValue() &&
          currentPageStore.getValue() + 1 < MAX_PAGES
        ) {
          dispatch('requestLoadMore', { trigger: 'auto' });
        }
      },
      [
        clearIdleTimer,
        contentStore,
        currentPageStore,
        dispatch,
        guardPolicyStore,
        loadingStore,
        metricsStore,
        scrollDataStore,
        virtualizationStore,
      ]
    )
  );

  // Guard (Priority 100): Single-flight, end-of-feed, policy toggle, and cooldown checks for pagination
  useScrollActionGuard(
    'requestLoadMore',
    useCallback(
      (payload, controller) => {
        const now = Date.now();
        const policy = guardPolicyStore.getValue();
        const metrics = metricsStore.getValue();
        const nextPage = currentPageStore.getValue() + 1;

        const blockWith = (
          reason:
            | 'IN_FLIGHT_LOCK'
            | 'END_OF_FEED'
            | 'AUTO_LOAD_DISABLED'
            | 'COOLDOWN_ACTIVE',
          detail: string
        ) => {
          metricsStore.setValue({
            ...metrics,
            loadBlockedCount: metrics.loadBlockedCount + 1,
          });
          recordDecision('requestLoadMore', 'blocked', reason, detail, now);
          controller.abort(reason);
        };

        if (loadingStore.getValue()) {
          blockWith('IN_FLIGHT_LOCK', 'Page fetch already in flight');
          return;
        }

        if (nextPage >= MAX_PAGES) {
          blockWith(
            'END_OF_FEED',
            `Reached page cap (${MAX_PAGES}/${MAX_PAGES})`
          );
          return;
        }

        if (payload.trigger === 'auto' && !policy.autoLoadEnabled) {
          blockWith(
            'AUTO_LOAD_DISABLED',
            'Auto infinite load disabled by policy'
          );
          return;
        }

        const cooldownElapsed = now - lastLoadFinishedAtRef.current;
        if (
          payload.trigger === 'auto' &&
          policy.loadCooldownMs > 0 &&
          lastLoadFinishedAtRef.current > 0 &&
          cooldownElapsed < policy.loadCooldownMs
        ) {
          blockWith(
            'COOLDOWN_ACTIVE',
            `Auto-load cooldown (${cooldownElapsed}ms < ${policy.loadCooldownMs}ms)`
          );
        }
      },
      [
        currentPageStore,
        guardPolicyStore,
        loadingStore,
        metricsStore,
        recordDecision,
      ]
    )
  );

  // Command (Priority 50): Fetch deterministic next page and immediately expand virtualized canvas height
  useScrollCommandHandler(
    'requestLoadMore',
    useCallback(
      async (payload) => {
        const gen = loadGenerationRef.current;
        const nextPage = currentPageStore.getValue() + 1;
        const count = payload.itemsPerPage ?? ITEMS_PER_PAGE;
        const startTime = Date.now();

        loadingStore.setValue(true);

        try {
          if (loadDelayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, loadDelayMs));
          }

          if (!mountedRef.current || loadGenerationRef.current !== gen) {
            return;
          }

          const currentContent = contentStore.getValue();
          const newItems = generateScrollContent(
            nextPage,
            count,
            currentContent.length
          );
          const nextContent = [...currentContent, ...newItems];
          contentStore.setValue(nextContent);
          currentPageStore.setValue(nextPage);

          const activeContainer = containerRef.target;
          const viewportHeight =
            activeContainer?.clientHeight ||
            virtualizationStore.getValue().containerHeight ||
            DEFAULT_VIEWPORT_HEIGHT;
          const currentScrollTop =
            activeContainer?.scrollTop ?? scrollDataStore.getValue().scrollTop;

          virtualizationStore.setValue(
            calculateVirtualization(
              currentScrollTop,
              viewportHeight,
              ROW_HEIGHT,
              nextContent.length
            )
          );

          const finishNow = Date.now();
          lastLoadFinishedAtRef.current = finishNow;
          const durationMs = finishNow - startTime;
          const metrics = metricsStore.getValue();

          metricsStore.setValue({
            ...metrics,
            loadAllowedCount: metrics.loadAllowedCount + 1,
            loadedPages: nextPage + 1,
            lastLoadDurationMs: durationMs,
          });

          recordDecision(
            'requestLoadMore',
            'allowed',
            'LOAD_ALLOWED',
            `Loaded page ${nextPage + 1}/${MAX_PAGES} (+${count} items, total ${nextContent.length})`,
            finishNow
          );
        } finally {
          if (mountedRef.current && loadGenerationRef.current === gen) {
            loadingStore.setValue(false);
          }
        }
      },
      [
        containerRef,
        contentStore,
        currentPageStore,
        loadDelayMs,
        loadingStore,
        metricsStore,
        recordDecision,
        scrollDataStore,
        virtualizationStore,
      ]
    )
  );

  useScrollCommandHandler(
    'scrollToPreset',
    useCallback(
      (payload) => {
        const container = containerRef.target;
        const totalHeight = contentStore.getValue().length * ROW_HEIGHT;
        const clientHeight = container?.clientHeight || DEFAULT_VIEWPORT_HEIGHT;
        const maxScroll = Math.max(0, totalHeight - clientHeight);

        const target =
          payload.preset === 'top'
            ? 0
            : payload.preset === 'middle'
              ? Math.round(maxScroll / 2)
              : maxScroll;

        dispatch('smoothScrollTo', { target });
      },
      [containerRef, contentStore, dispatch]
    )
  );

  useScrollCommandHandler(
    'smoothScrollTo',
    useCallback(
      (payload) => {
        const container = containerRef.target;
        if (!container) return;

        stopAutoScrollLoop();
        if (autoScrollingStore.getValue()) {
          autoScrollingStore.setValue(false);
        }
        cancelSmoothAnimation();

        const maxScroll = Math.max(
          0,
          contentStore.getValue().length * ROW_HEIGHT - container.clientHeight
        );
        const clampedTarget = Math.min(Math.max(0, payload.target), maxScroll);
        const start = container.scrollTop;
        const distance = clampedTarget - start;

        if (Math.abs(distance) < 1) {
          container.scrollTop = clampedTarget;
          activeMotionStore.setValue('idle');
          dispatch('reportScroll', {
            scrollTop: clampedTarget,
            scrollLeft: container.scrollLeft,
            clientHeight: container.clientHeight || DEFAULT_VIEWPORT_HEIGHT,
            source: 'programmatic',
          });
          return;
        }

        const duration = Math.min(
          720,
          Math.max(240, Math.abs(distance) * 0.25)
        );
        let startTime: number | null = null;
        activeMotionStore.setValue('smooth');

        const animate = (currentTime: number) => {
          const activeContainer = containerRef.target;
          if (!mountedRef.current || !activeContainer) {
            smoothRafIdRef.current = null;
            return;
          }

          if (startTime === null) startTime = currentTime;
          const elapsed = currentTime - startTime;
          const progress = Math.min(elapsed / duration, 1);
          const easeInOutCubic =
            progress < 0.5
              ? 4 * progress * progress * progress
              : 1 - (-2 * progress + 2) ** 3 / 2;

          const nextTop = start + distance * easeInOutCubic;
          activeContainer.scrollTop = nextTop;

          if (progress < 1) {
            dispatch('reportScroll', {
              scrollTop: activeContainer.scrollTop,
              scrollLeft: activeContainer.scrollLeft,
              clientHeight:
                activeContainer.clientHeight || DEFAULT_VIEWPORT_HEIGHT,
              source: 'programmatic',
            });
            smoothRafIdRef.current = requestAnimationFrame(animate);
          } else {
            smoothRafIdRef.current = null;
            activeContainer.scrollTop = clampedTarget;
            activeMotionStore.setValue('idle');
            dispatch('reportScroll', {
              scrollTop: clampedTarget,
              scrollLeft: activeContainer.scrollLeft,
              clientHeight:
                activeContainer.clientHeight || DEFAULT_VIEWPORT_HEIGHT,
              source: 'programmatic',
            });
          }
        };

        smoothRafIdRef.current = requestAnimationFrame(animate);
      },
      [
        activeMotionStore,
        autoScrollingStore,
        cancelSmoothAnimation,
        containerRef,
        contentStore,
        dispatch,
        stopAutoScrollLoop,
      ]
    )
  );

  useScrollCommandHandler(
    'setAutoScroll',
    useCallback(
      (payload) => {
        cancelSmoothAnimation();
        const nextSpeed =
          typeof payload.speed === 'number'
            ? payload.speed
            : scrollSpeedStore.getValue();

        scrollSpeedStore.setValue(nextSpeed);
        autoScrollingStore.setValue(payload.enabled);
        stopAutoScrollLoop();

        if (!payload.enabled) {
          if (activeMotionStore.getValue() === 'auto') {
            activeMotionStore.setValue('idle');
          }
          return;
        }

        activeMotionStore.setValue('auto');

        autoScrollIntervalRef.current = setInterval(() => {
          const container = containerRef.target;
          if (!mountedRef.current || !container) return;

          const speed = scrollSpeedStore.getValue() || 4;
          const contentLen = contentStore.getValue().length;
          const expectedHeight = contentLen * ROW_HEIGHT;
          const effectiveHeight = Math.max(
            container.scrollHeight,
            expectedHeight
          );
          const clientHeight =
            container.clientHeight || DEFAULT_VIEWPORT_HEIGHT;
          const maxScroll = Math.max(0, effectiveHeight - clientHeight);
          const nextScrollTop = Math.min(
            maxScroll,
            container.scrollTop + speed
          );

          container.scrollTop = nextScrollTop;
          dispatch('reportScroll', {
            scrollTop: nextScrollTop,
            scrollLeft: container.scrollLeft,
            clientHeight,
            source: 'programmatic',
          });

          if (nextScrollTop >= maxScroll) {
            const hasMorePages = currentPageStore.getValue() + 1 < MAX_PAGES;
            const autoLoad = guardPolicyStore.getValue().autoLoadEnabled;
            const isLoading = loadingStore.getValue();

            if (!hasMorePages || (!autoLoad && !isLoading)) {
              stopAutoScrollLoop();
              autoScrollingStore.setValue(false);
              activeMotionStore.setValue('idle');
            }
          }
        }, 16);
      },
      [
        activeMotionStore,
        autoScrollingStore,
        cancelSmoothAnimation,
        containerRef,
        contentStore,
        currentPageStore,
        dispatch,
        guardPolicyStore,
        loadingStore,
        scrollSpeedStore,
        stopAutoScrollLoop,
      ]
    )
  );

  useScrollCommandHandler(
    'updateGuardPolicy',
    useCallback(
      (payload) => {
        const current = guardPolicyStore.getValue();
        guardPolicyStore.setValue({ ...current, ...payload });
      },
      [guardPolicyStore]
    )
  );

  useScrollCommandHandler(
    'cancelActiveMotion',
    useCallback(() => {
      const wasActive =
        smoothRafIdRef.current !== null ||
        autoScrollIntervalRef.current !== null ||
        autoScrollingStore.getValue() ||
        activeMotionStore.getValue() !== 'idle';

      if (!wasActive) return;

      cancelSmoothAnimation();
      stopAutoScrollLoop();
      if (autoScrollingStore.getValue()) {
        autoScrollingStore.setValue(false);
      }
      if (activeMotionStore.getValue() !== 'idle') {
        activeMotionStore.setValue('idle');
      }
    }, [
      activeMotionStore,
      autoScrollingStore,
      cancelSmoothAnimation,
      stopAutoScrollLoop,
    ])
  );

  useScrollCommandHandler(
    'resetScroll',
    useCallback(() => {
      loadGenerationRef.current += 1;
      cancelSmoothAnimation();
      stopAutoScrollLoop();
      clearIdleTimer();

      lastAllowedScrollTimeRef.current = 0;
      lastThrottleLogTimeRef.current = 0;
      lastTelemetryTimeRef.current = 0;
      lastScrollTopRef.current = 0;
      lastLoadFinishedAtRef.current = 0;

      loadingStore.setValue(false);
      autoScrollingStore.setValue(false);
      activeMotionStore.setValue('idle');
      currentPageStore.setValue(0);
      contentStore.setValue(generateScrollContent(0, INITIAL_ITEM_COUNT, 0));
      scrollDataStore.setValue(initialScrollData);
      virtualizationStore.setValue(initialVirtualization);
      guardPolicyStore.setValue(initialGuardPolicy);
      guardDecisionsStore.setValue([]);
      metricsStore.setValue(createInitialScrollMetrics());

      containerRef.executeIfMounted((target) => {
        target.scrollTop = 0;
        target.scrollLeft = 0;
      });
    }, [
      activeMotionStore,
      autoScrollingStore,
      cancelSmoothAnimation,
      clearIdleTimer,
      containerRef,
      contentStore,
      currentPageStore,
      guardDecisionsStore,
      guardPolicyStore,
      loadingStore,
      metricsStore,
      scrollDataStore,
      stopAutoScrollLoop,
      virtualizationStore,
    ])
  );

  useScrollActionObserver(
    'resetScroll',
    useCallback(() => {
      // Reserved for non-blocking analytics/telemetry observation after reset completes
    }, [])
  );

  return <>{children}</>;
}
