/**
 * Structural AbortSignal contract compatible with DOM, Node.js, and React Native/Hermes.
 */
export interface CapabilityAbortSignal {
  readonly aborted: boolean;
  readonly reason?: unknown;
  addEventListener?(
    type: 'abort',
    listener: () => void,
    options?: { once?: boolean },
  ): void;
  removeEventListener?(type: 'abort', listener: () => void): void;
}

/**
 * Structural AbortController contract matching standard runtimes.
 */
export interface CapabilityAbortController {
  readonly signal: CapabilityAbortSignal;
  abort(reason?: unknown): void;
}

interface TimerGlobal {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  AbortController?: new () => CapabilityAbortController;
}

function getTimerGlobal(): TimerGlobal {
  return globalThis as unknown as TimerGlobal;
}

export function scheduleTimer(callback: () => void, ms: number): unknown {
  return getTimerGlobal().setTimeout(callback, ms);
}

export function cancelTimer(handle: unknown): void {
  if (handle !== undefined && handle !== null) {
    getTimerGlobal().clearTimeout(handle);
  }
}

export function scheduleMicrotask(callback: () => void): void {
  void Promise.resolve().then(callback);
}

/**
 * Creates a standard AbortController when available on globalThis, or a minimal pure-ES fallback.
 */
export function createCapabilityAbortController(): CapabilityAbortController {
  const GlobalAbortController = getTimerGlobal().AbortController;
  if (typeof GlobalAbortController === 'function') {
    return new GlobalAbortController();
  }

  let aborted = false;
  let reason: unknown;
  const listeners = new Set<() => void>();

  const signal: CapabilityAbortSignal = {
    get aborted() {
      return aborted;
    },
    get reason() {
      return reason;
    },
    addEventListener(type, listener) {
      if (type === 'abort') {
        if (aborted) {
          listener();
          return;
        }
        listeners.add(listener);
      }
    },
    removeEventListener(type, listener) {
      if (type === 'abort') {
        listeners.delete(listener);
      }
    },
  };

  return {
    signal,
    abort(nextReason?: unknown) {
      if (aborted) return;
      aborted = true;
      reason = nextReason ?? 'Aborted';
      for (const listener of [...listeners]) {
        listeners.delete(listener);
        listener();
      }
    },
  };
}

/**
 * Attaches an abort listener to a CapabilityAbortSignal and returns a cleanup function.
 */
export function subscribeAbortSignal(
  signal: CapabilityAbortSignal | undefined,
  onAbort: () => void,
): () => void {
  if (!signal) return () => {};
  if (signal.aborted) {
    onAbort();
    return () => {};
  }
  if (typeof signal.addEventListener !== 'function') {
    return () => {};
  }
  signal.addEventListener('abort', onAbort, { once: true });
  return () => {
    signal.removeEventListener?.('abort', onAbort);
  };
}

/**
 * Deep-clones JSON-serializable values across simulated or real process boundaries.
 */
export function jsonClone<T>(value: T): T {
  if (value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}
