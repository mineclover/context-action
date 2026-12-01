import { useStoreValue } from '@context-action/react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ScrollPageRefactored } from '../ScrollPageRefactored';
import { useScrollActions } from './actions/useScrollActions';
import {
  calculateGuardBlockRate,
  calculateSavedDomRatio,
  calculateScrollPercentage,
  calculateVirtualization,
  DEFAULT_LOAD_COOLDOWN_MS,
  DEFAULT_VIEWPORT_HEIGHT,
  INITIAL_ITEM_COUNT,
  ITEMS_PER_PAGE,
  MAX_PAGES,
  ROW_HEIGHT,
  VELOCITY_IDLE_MS,
} from './business/scroll-rules';
import {
  ScrollActionProvider,
  ScrollRefProvider,
  ScrollStoreProvider,
  useScrollRef,
  useScrollStore,
} from './contexts/ScrollContexts';
import { ScrollHandlerRegistry } from './handlers/ScrollHandlerRegistry';

function ScrollHarness({
  containerElement,
}: {
  containerElement: HTMLDivElement;
}) {
  const containerRef = useScrollRef('container');
  const autoScrolling = useStoreValue(useScrollStore('autoScrolling'));
  const virtualization = useStoreValue(useScrollStore('virtualization'));
  const metrics = useStoreValue(useScrollStore('metrics'));
  const scrollData = useStoreValue(useScrollStore('scrollData'));
  const content = useStoreValue(useScrollStore('content'));
  const loading = useStoreValue(useScrollStore('loading'));
  const guardDecisions = useStoreValue(useScrollStore('guardDecisions'));
  const {
    cancelActiveMotion,
    reportScroll,
    requestLoadMore,
    resetScroll,
    setAutoScroll,
    updateGuardPolicy,
  } = useScrollActions();

  useEffect(() => {
    containerRef.setRef(containerElement);
    return () => containerRef.setRef(null);
  }, [containerElement, containerRef]);

  return (
    <div>
      <span data-testid="auto-scrolling-state">
        {autoScrolling ? 'on' : 'off'}
      </span>
      <span data-testid="total-height">{virtualization.totalHeight}</span>
      <span data-testid="content-count">{content.length}</span>
      <span data-testid="loading-state">{loading ? 'yes' : 'no'}</span>
      <span data-testid="raw-events">{metrics.rawScrollEvents}</span>
      <span data-testid="allowed-events">{metrics.allowedScrollEvents}</span>
      <span data-testid="blocked-events">{metrics.blockedScrollEvents}</span>
      <span data-testid="load-blocked">{metrics.loadBlockedCount}</span>
      <span data-testid="velocity">{scrollData.velocity}</span>
      <span data-testid="top-decision">
        {guardDecisions[0]?.reason ?? 'none'}
      </span>
      <button
        type="button"
        data-testid="start-auto-scroll"
        onClick={() => void setAutoScroll(true, 120)}
      >
        Start
      </button>
      <button
        type="button"
        data-testid="disable-auto-load"
        onClick={() => void updateGuardPolicy({ autoLoadEnabled: false })}
      >
        DisableAutoLoad
      </button>
      <button
        type="button"
        data-testid="report-scroll-500"
        onClick={() =>
          void reportScroll({
            scrollTop: 500,
            scrollLeft: 0,
            clientHeight: DEFAULT_VIEWPORT_HEIGHT,
            source: 'user',
          })
        }
      >
        Scroll500
      </button>
      <button
        type="button"
        data-testid="report-scroll-520"
        onClick={() =>
          void reportScroll({
            scrollTop: 520,
            scrollLeft: 0,
            clientHeight: DEFAULT_VIEWPORT_HEIGHT,
            source: 'user',
          })
        }
      >
        Scroll520
      </button>
      <button
        type="button"
        data-testid="report-scroll-0"
        onClick={() =>
          void reportScroll({
            scrollTop: 0,
            scrollLeft: 0,
            clientHeight: DEFAULT_VIEWPORT_HEIGHT,
            source: 'user',
          })
        }
      >
        Scroll0
      </button>
      <button
        type="button"
        data-testid="load-manual"
        onClick={() => void requestLoadMore('manual')}
      >
        LoadManual
      </button>
      <button
        type="button"
        data-testid="load-auto"
        onClick={() => void requestLoadMore('auto')}
      >
        LoadAuto
      </button>
      <button
        type="button"
        data-testid="cancel-motion"
        onClick={() => void cancelActiveMotion('user-input')}
      >
        Cancel
      </button>
      <button
        type="button"
        data-testid="reset-scroll"
        onClick={() => void resetScroll()}
      >
        Reset
      </button>
    </div>
  );
}

function createMockScrollContainer(scrollHeight = 1000, clientHeight = 400) {
  const div = document.createElement('div');
  Object.defineProperty(div, 'scrollHeight', {
    value: scrollHeight,
    configurable: true,
  });
  Object.defineProperty(div, 'clientHeight', {
    value: clientHeight,
    configurable: true,
  });
  div.scrollTop = 0;
  return div;
}

describe('scroll-rules pure virtualization and telemetry math', () => {
  it('maintains constant totalHeight and clamps overscanned windows cleanly', () => {
    const start = calculateVirtualization(0, 440, 128, 30, 3);
    expect(start.totalHeight).toBe(3840);
    expect(start.visibleStartIndex).toBe(0);
    expect(start.visibleEndIndex).toBe(4);
    expect(start.startIndex).toBe(0);
    expect(start.endIndex).toBe(7);
    expect(start.renderedCount).toBe(7);

    const mid = calculateVirtualization(1920, 440, 128, 30, 3);
    expect(mid.totalHeight).toBe(3840);
    expect(mid.visibleStartIndex).toBe(15);
    expect(mid.visibleEndIndex).toBe(19);
    expect(mid.startIndex).toBe(12);
    expect(mid.endIndex).toBe(22);

    const end = calculateVirtualization(99999, 440, 128, 30, 3);
    expect(end.totalHeight).toBe(3840);
    expect(end.endIndex).toBe(30);
    expect(calculateScrollPercentage(3400, 3840, 440)).toBe(100);
    expect(calculateSavedDomRatio(30, 7)).toBe(77);
    expect(calculateGuardBlockRate(3, 10)).toBe(30);
  });
});

describe('ScrollHandlerRegistry (ActionGuard throttle, single-flight load, ref motion)', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('throttles rapid mid-list reportScroll calls via useActionGuard while allowing boundaries and decaying velocity to idle', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-27T00:00:00.000Z'));
    const container = createMockScrollContainer(3840, DEFAULT_VIEWPORT_HEIGHT);

    render(
      <ScrollActionProvider>
        <ScrollStoreProvider>
          <ScrollRefProvider>
            <ScrollHandlerRegistry loadDelayMs={200}>
              <ScrollHarness containerElement={container} />
            </ScrollHandlerRegistry>
          </ScrollRefProvider>
        </ScrollStoreProvider>
      </ScrollActionProvider>
    );

    await act(async () => {
      screen.getByTestId('report-scroll-500').click();
      vi.advanceTimersByTime(5);
    });
    expect(screen.getByTestId('allowed-events').textContent).toBe('1');
    expect(screen.getByTestId('blocked-events').textContent).toBe('0');

    // Within 16ms throttle window -> aborted by guard
    await act(async () => {
      screen.getByTestId('report-scroll-520').click();
      vi.advanceTimersByTime(5);
    });
    expect(screen.getByTestId('raw-events').textContent).toBe('2');
    expect(screen.getByTestId('allowed-events').textContent).toBe('1');
    expect(screen.getByTestId('blocked-events').textContent).toBe('1');

    // Boundary (0px) bypasses throttle guard
    await act(async () => {
      screen.getByTestId('report-scroll-0').click();
      vi.advanceTimersByTime(16);
    });
    expect(screen.getByTestId('allowed-events').textContent).toBe('2');
    expect(Number(screen.getByTestId('velocity').textContent)).toBeGreaterThan(
      0
    );

    // Velocity decays back to 0 when idle
    await act(async () => {
      vi.advanceTimersByTime(VELOCITY_IDLE_MS + 32);
    });
    expect(screen.getByTestId('velocity').textContent).toBe('0');
  });

  it('enforces single-flight lock, cooldown, auto-load policy, and cancels stale loads on resetScroll', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-27T00:00:00.000Z'));
    const container = createMockScrollContainer(3840, DEFAULT_VIEWPORT_HEIGHT);

    render(
      <ScrollActionProvider>
        <ScrollStoreProvider>
          <ScrollRefProvider>
            <ScrollHandlerRegistry loadDelayMs={200}>
              <ScrollHarness containerElement={container} />
            </ScrollHandlerRegistry>
          </ScrollRefProvider>
        </ScrollStoreProvider>
      </ScrollActionProvider>
    );

    await act(async () => {
      screen.getByTestId('load-manual').click();
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(screen.getByTestId('loading-state').textContent).toBe('yes');

    // Duplicate click while loading is aborted with IN_FLIGHT_LOCK
    await act(async () => {
      screen.getByTestId('load-manual').click();
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(screen.getByTestId('load-blocked').textContent).toBe('1');
    expect(screen.getByTestId('top-decision').textContent).toBe(
      'IN_FLIGHT_LOCK'
    );

    // Finish first page load -> totalHeight updates immediately
    await act(async () => {
      await vi.advanceTimersByTimeAsync(220);
    });
    expect(screen.getByTestId('loading-state').textContent).toBe('no');
    expect(screen.getByTestId('content-count').textContent).toBe(
      String(INITIAL_ITEM_COUNT + ITEMS_PER_PAGE)
    );
    expect(screen.getByTestId('total-height').textContent).toBe(
      String((INITIAL_ITEM_COUNT + ITEMS_PER_PAGE) * ROW_HEIGHT)
    );

    // Auto load inside cooldown window is aborted with COOLDOWN_ACTIVE
    await act(async () => {
      screen.getByTestId('load-auto').click();
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(screen.getByTestId('top-decision').textContent).toBe(
      'COOLDOWN_ACTIVE'
    );

    // Disabling autoLoad blocks auto trigger cleanly
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DEFAULT_LOAD_COOLDOWN_MS + 20);
      screen.getByTestId('disable-auto-load').click();
      await vi.advanceTimersByTimeAsync(16);
      screen.getByTestId('load-auto').click();
      await vi.advanceTimersByTimeAsync(16);
    });
    expect(screen.getByTestId('top-decision').textContent).toBe(
      'AUTO_LOAD_DISABLED'
    );

    // In-flight load cancelled by resetScroll never commits stale items
    await act(async () => {
      screen.getByTestId('load-manual').click();
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(screen.getByTestId('loading-state').textContent).toBe('yes');

    await act(async () => {
      screen.getByTestId('reset-scroll').click();
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.getByTestId('content-count').textContent).toBe(
      String(INITIAL_ITEM_COUNT)
    );
    expect(screen.getByTestId('loading-state').textContent).toBe('no');
  });

  it('advances auto-scroll cleanly, stops at bottom when auto-load is off, and stops on cancel/reset/unmount', async () => {
    vi.useFakeTimers();
    const container = createMockScrollContainer(3840, DEFAULT_VIEWPORT_HEIGHT);

    const view = render(
      <ScrollActionProvider>
        <ScrollStoreProvider>
          <ScrollRefProvider>
            <ScrollHandlerRegistry loadDelayMs={0}>
              <ScrollHarness containerElement={container} />
            </ScrollHandlerRegistry>
          </ScrollRefProvider>
        </ScrollStoreProvider>
      </ScrollActionProvider>
    );

    await act(async () => {
      screen.getByTestId('disable-auto-load').click();
      vi.advanceTimersByTime(16);
      screen.getByTestId('start-auto-scroll').click();
      vi.advanceTimersByTime(16 * 3);
    });

    expect(container.scrollTop).toBe(360);
    expect(screen.getByTestId('auto-scrolling-state').textContent).toBe('on');

    // User input interrupts auto-scroll immediately
    await act(async () => {
      screen.getByTestId('cancel-motion').click();
      vi.advanceTimersByTime(64);
    });
    expect(container.scrollTop).toBe(360);
    expect(screen.getByTestId('auto-scrolling-state').textContent).toBe('off');

    // Run until maxScroll (3840 - 440 = 3400) -> stops cleanly without oscillating
    await act(async () => {
      screen.getByTestId('start-auto-scroll').click();
      vi.advanceTimersByTime(16 * 30);
    });
    expect(container.scrollTop).toBe(3400);
    expect(screen.getByTestId('auto-scrolling-state').textContent).toBe('off');

    // Reset + restart + unmount cleanup
    await act(async () => {
      screen.getByTestId('reset-scroll').click();
      vi.advanceTimersByTime(16);
    });
    expect(container.scrollTop).toBe(0);

    await act(async () => {
      screen.getByTestId('start-auto-scroll').click();
      vi.advanceTimersByTime(16);
    });
    expect(container.scrollTop).toBe(120);

    view.unmount();
    await act(async () => {
      vi.advanceTimersByTime(160);
    });
    expect(container.scrollTop).toBe(120);
  });

  it('renders ScrollPageRefactored with fixed-height canvas, allows manual scroll past #10, and supports load + reset', async () => {
    vi.useFakeTimers();
    render(<ScrollPageRefactored />);

    const viewport = screen.getByTestId('scroll-viewport');
    const canvas = screen.getByTestId('scroll-canvas');
    expect(canvas.style.height).toBe(`${INITIAL_ITEM_COUNT * ROW_HEIGHT}px`);
    expect(screen.getByTestId('metric-rendered-ratio').textContent).toContain(
      `/ ${INITIAL_ITEM_COUNT}`
    );

    Object.defineProperty(viewport, 'clientHeight', {
      value: DEFAULT_VIEWPORT_HEIGHT,
      configurable: true,
    });
    viewport.scrollTop = 2000;

    await act(async () => {
      fireEvent.scroll(viewport);
      await vi.advanceTimersByTimeAsync(32);
    });

    // Item #17 (index 16) is well inside [2000..2440], proving past-#10 reachability
    expect(screen.getByTestId('scroll-item-17')).toBeTruthy();
    expect(canvas.style.height).toBe(`${INITIAL_ITEM_COUNT * ROW_HEIGHT}px`);

    // Load more expands feed from 30 -> 45 items and updates canvas height
    await act(async () => {
      screen.getByTestId('load-more-btn').click();
      await vi.advanceTimersByTimeAsync(520);
    });
    expect(screen.getByTestId('metric-page').textContent).toBe(
      `2 / ${MAX_PAGES}`
    );
    expect(canvas.style.height).toBe(
      `${(INITIAL_ITEM_COUNT + ITEMS_PER_PAGE) * ROW_HEIGHT}px`
    );

    // Reset restores 30 items and page 1
    await act(async () => {
      screen.getByTestId('reset-scroll-btn').click();
      await vi.advanceTimersByTimeAsync(32);
    });
    expect(screen.getByTestId('metric-page').textContent).toBe(
      `1 / ${MAX_PAGES}`
    );
    expect(canvas.style.height).toBe(`${INITIAL_ITEM_COUNT * ROW_HEIGHT}px`);
  });
});
