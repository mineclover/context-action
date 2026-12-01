import type { CapabilityDescriptor } from './contracts.js';
import type { SerializedCapabilityError } from './errors.js';
import { cancelTimer, jsonClone, scheduleMicrotask, scheduleTimer } from './runtime-env.js';

/**
 * Canonical message roles across the Client <-> Host Gateway boundary.
 */
export type CapabilityWireMessageKind =
  | 'handshake'
  | 'discover'
  | 'request'
  | 'response'
  | 'cancel'
  | 'event'
  | 'event_batch'
  | 'subscribe'
  | 'unsubscribe'
  | 'snapshot';

/**
 * Common envelope metadata shared by all capability wire messages.
 */
export interface CapabilityWireEnvelope {
  readonly connectionId: string;
  readonly timestamp: number;
  readonly requestId?: string;
  readonly actionId?: string;
  readonly sessionId?: string;
  readonly subscriptionId?: string;
  readonly capabilityId?: string;
  readonly contractVersion?: string;
  readonly sequence?: number;
  readonly clientOrigin?: string;
}

export interface HandshakeMessage extends CapabilityWireEnvelope {
  readonly type: 'handshake';
  readonly phase: 'init' | 'ack';
  readonly protocolVersion: string;
  readonly accepted?: boolean;
  readonly reason?: string;
}

export interface DiscoverMessage extends CapabilityWireEnvelope {
  readonly type: 'discover';
  readonly phase: 'query' | 'result';
  readonly capabilities?: readonly CapabilityDescriptor[];
}

export interface RequestMessage extends CapabilityWireEnvelope {
  readonly type: 'request';
  readonly capabilityId: string;
  readonly contractVersion: string;
  readonly requestId: string;
  readonly input: unknown;
}

export interface ResponseMessage extends CapabilityWireEnvelope {
  readonly type: 'response';
  readonly capabilityId: string;
  readonly contractVersion: string;
  readonly requestId: string;
  readonly ok: boolean;
  readonly result?: unknown;
  readonly error?: SerializedCapabilityError;
}

export interface CancelMessage extends CapabilityWireEnvelope {
  readonly type: 'cancel';
  readonly requestId: string;
  readonly capabilityId?: string;
  readonly reason?: string;
}

export interface EventMessage extends CapabilityWireEnvelope {
  readonly type: 'event';
  readonly capabilityId: string;
  readonly contractVersion: string;
  readonly sequence: number;
  readonly payload: unknown;
}

export interface EventBatchMessage extends CapabilityWireEnvelope {
  readonly type: 'event_batch';
  readonly events: readonly EventMessage[];
  readonly droppedCount?: number;
}

export interface SubscribeMessage extends CapabilityWireEnvelope {
  readonly type: 'subscribe';
  readonly phase: 'request' | 'ack';
  readonly capabilityId: string;
  readonly contractVersion: string;
  readonly subscriptionId: string;
  readonly requestId: string;
  readonly input?: unknown;
  readonly ok?: boolean;
  readonly error?: SerializedCapabilityError;
}

export interface UnsubscribeMessage extends CapabilityWireEnvelope {
  readonly type: 'unsubscribe';
  readonly subscriptionId: string;
  readonly capabilityId?: string;
}

export interface SnapshotItem {
  readonly sessionId: string;
  readonly capabilityId: string;
  readonly status: string;
  readonly owner: string;
  readonly survivesClientReload: boolean;
  readonly state: unknown;
  readonly lastSequence: number;
  readonly updatedAt: number;
}

export interface SnapshotMessage extends CapabilityWireEnvelope {
  readonly type: 'snapshot';
  readonly phase: 'query' | 'result';
  readonly requestId: string;
  readonly sessions?: readonly SnapshotItem[];
  readonly error?: SerializedCapabilityError;
}

/**
 * Discriminated union of all wire messages exchanged over CapabilityTransport.
 */
export type CapabilityMessage =
  | HandshakeMessage
  | DiscoverMessage
  | RequestMessage
  | ResponseMessage
  | CancelMessage
  | EventMessage
  | EventBatchMessage
  | SubscribeMessage
  | UnsubscribeMessage
  | SnapshotMessage;

/**
 * Transport connection lifecycle state.
 */
export type CapabilityTransportConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected';

/**
 * Platform-independent transport port separating Client and Host Gateway.
 */
export interface CapabilityTransport {
  connect(): Promise<void>;
  disconnect(reason?: string): Promise<void>;
  send(message: CapabilityMessage): Promise<void>;
  onMessage(listener: (message: CapabilityMessage) => void): () => void;
  onStateChange(
    listener: (state: CapabilityTransportConnectionState, reason?: string) => void,
  ): () => void;
  getState(): CapabilityTransportConnectionState;
}

/**
 * Configurable fault-injection state for simulating real host/bridge failures.
 */
export interface CapabilityFaultPolicy {
  readonly delayMs?: number;
  readonly forcePermissionDenied?: boolean;
  readonly forceForbidden?: boolean;
  readonly disconnectOnSend?: boolean;
  readonly dropResponse?: boolean;
  readonly duplicateEventCount?: number;
  readonly reorderEvents?: boolean;
  readonly overrideConnectionId?: string;
  readonly overrideClientOrigin?: string;
  readonly corruptResponsePayload?: boolean;
}

export interface FaultInjectableTransport extends CapabilityTransport {
  setFaults(patch: Partial<CapabilityFaultPolicy>): void;
  getFaults(): CapabilityFaultPolicy;
  resetFaults(): void;
}

export interface MemoryTransportPairOptions {
  readonly latencyMs?: number;
}

/**
 * Creates a paired async in-memory transport where every wire message is JSON-cloned
 * and delivered asynchronously, enforcing the process/bridge serialization boundary.
 */
export function createMemoryTransportPair(
  options: MemoryTransportPairOptions = {},
): {
  readonly clientTransport: CapabilityTransport;
  readonly hostTransport: CapabilityTransport;
} {
  const latencyMs = options.latencyMs ?? 0;
  let state: CapabilityTransportConnectionState = 'disconnected';
  const clientMessageListeners = new Set<(message: CapabilityMessage) => void>();
  const hostMessageListeners = new Set<(message: CapabilityMessage) => void>();
  const clientStateListeners = new Set<
    (next: CapabilityTransportConnectionState, reason?: string) => void
  >();
  const hostStateListeners = new Set<
    (next: CapabilityTransportConnectionState, reason?: string) => void
  >();

  const setState = (
    next: CapabilityTransportConnectionState,
    reason?: string,
  ): void => {
    if (state === next) return;
    state = next;
    for (const listener of [...clientStateListeners]) {
      listener(next, reason);
    }
    for (const listener of [...hostStateListeners]) {
      listener(next, reason);
    }
  };

  const deliver = (
    listeners: Set<(message: CapabilityMessage) => void>,
    message: CapabilityMessage,
  ): void => {
    const cloned = jsonClone(message);
    const dispatch = (): void => {
      if (state !== 'connected') return;
      for (const listener of [...listeners]) {
        listener(jsonClone(cloned));
      }
    };
    if (latencyMs > 0) {
      scheduleTimer(dispatch, latencyMs);
    } else {
      scheduleMicrotask(dispatch);
    }
  };

  const makeEndpoint = (
    outgoingListeners: Set<(message: CapabilityMessage) => void>,
    incomingListeners: Set<(message: CapabilityMessage) => void>,
    stateListeners: Set<
      (next: CapabilityTransportConnectionState, reason?: string) => void
    >,
  ): CapabilityTransport => ({
    async connect() {
      setState('connecting');
      setState('connected');
    },
    async disconnect(reason?: string) {
      setState('disconnected', reason);
    },
    async send(message) {
      if (state !== 'connected') {
        throw new Error('CapabilityTransport is disconnected.');
      }
      deliver(outgoingListeners, message);
    },
    onMessage(listener) {
      incomingListeners.add(listener);
      return () => incomingListeners.delete(listener);
    },
    onStateChange(listener) {
      stateListeners.add(listener);
      return () => stateListeners.delete(listener);
    },
    getState() {
      return state;
    },
  });

  return {
    clientTransport: makeEndpoint(
      hostMessageListeners,
      clientMessageListeners,
      clientStateListeners,
    ),
    hostTransport: makeEndpoint(
      clientMessageListeners,
      hostMessageListeners,
      hostStateListeners,
    ),
  };
}

/**
 * Wraps a CapabilityTransport with deterministic fault injection for Workbench and tests.
 */
export function createFaultInjectableTransport(
  inner: CapabilityTransport,
  initialFaults: CapabilityFaultPolicy = {},
): FaultInjectableTransport {
  let faults: CapabilityFaultPolicy = { ...initialFaults };
  let heldEvent: CapabilityMessage | null = null;

  const maybeDelay = async (ms: number | undefined): Promise<void> => {
    if (!ms || ms <= 0) return;
    await new Promise<void>((resolve) => {
      scheduleTimer(resolve, ms);
    });
  };

  const rewriteOutgoing = (message: CapabilityMessage): CapabilityMessage => {
    let next = message;
    if (faults.overrideConnectionId) {
      next = { ...next, connectionId: faults.overrideConnectionId };
    }
    if (faults.overrideClientOrigin) {
      next = { ...next, clientOrigin: faults.overrideClientOrigin };
    }
    return next;
  };

  const transformIncoming = (
    message: CapabilityMessage,
    listener: (msg: CapabilityMessage) => void,
  ): void => {
    if (message.type === 'response' && faults.dropResponse) {
      return;
    }

    if (
      message.type === 'response'
      && message.ok
      && faults.corruptResponsePayload
    ) {
      listener({
        ...message,
        result: { __corruptedByFaultInjection: true },
      });
      return;
    }

    if (
      message.type === 'request'
      && faults.forcePermissionDenied
    ) {
      // Handled at provider/authorizer when configured, or kept on wire.
    }

    if (message.type === 'event') {
      if (faults.reorderEvents) {
        if (heldEvent === null) {
          heldEvent = message;
          return;
        }
        const first = heldEvent;
        heldEvent = null;
        listener(message);
        listener(first);
        return;
      }

      const duplicateCount = faults.duplicateEventCount ?? 0;
      listener(message);
      for (let index = 0; index < duplicateCount; index += 1) {
        listener(jsonClone(message));
      }
      return;
    }

    listener(message);
  };

  return {
    setFaults(patch) {
      faults = { ...faults, ...patch };
      if (!faults.reorderEvents) {
        heldEvent = null;
      }
    },
    getFaults() {
      return { ...faults };
    },
    resetFaults() {
      faults = {};
      heldEvent = null;
    },
    connect() {
      return inner.connect();
    },
    disconnect(reason?: string) {
      heldEvent = null;
      return inner.disconnect(reason);
    },
    async send(message) {
      await maybeDelay(faults.delayMs);
      if (faults.disconnectOnSend && message.type === 'request') {
        await inner.disconnect('Fault injection: disconnectOnSend');
        throw new Error('Transport disconnected during send');
      }
      const rewritten = rewriteOutgoing(message);
      await inner.send(rewritten);
    },
    onMessage(listener) {
      return inner.onMessage((message) => {
        if (faults.delayMs && faults.delayMs > 0 && message.type === 'response') {
          scheduleTimer(() => transformIncoming(message, listener), faults.delayMs);
          return;
        }
        transformIncoming(message, listener);
      });
    },
    onStateChange(listener) {
      return inner.onStateChange(listener);
    },
    getState() {
      return inner.getState();
    },
  };
}

export interface BatchingTransportOptions {
  readonly eventBatchWindowMs?: number;
  readonly coalesceByCapability?: boolean;
  readonly maxBatchSize?: number;
  readonly now?: () => number;
}

export interface BatchingTransportMetrics {
  readonly wireSends: number;
  readonly eventsEnqueued: number;
  readonly eventsDelivered: number;
  readonly eventsCoalesced: number;
  readonly batchesFlushed: number;
}

export interface BatchingTransport extends CapabilityTransport {
  flush(): Promise<void>;
  getMetrics(): BatchingTransportMetrics;
  resetMetrics(): void;
  setOptions(patch: Partial<BatchingTransportOptions>): void;
}

/**
 * Wraps a Host CapabilityTransport to coalesce and batch high-frequency outgoing `event`
 * messages over a configurable time window, drastically reducing bridge/WebView traffic.
 */
export function createBatchingTransport(
  inner: CapabilityTransport,
  initialOptions: BatchingTransportOptions = {},
): BatchingTransport {
  let eventBatchWindowMs = initialOptions.eventBatchWindowMs ?? 16;
  let coalesceByCapability = initialOptions.coalesceByCapability ?? true;
  let maxBatchSize = initialOptions.maxBatchSize ?? 64;
  const now = initialOptions.now ?? Date.now;

  let wireSends = 0;
  let eventsEnqueued = 0;
  let eventsDelivered = 0;
  let eventsCoalesced = 0;
  let batchesFlushed = 0;

  let bufferedEvents: EventMessage[] = [];
  const coalescedIndexByKey = new Map<string, number>();
  let droppedInCurrentBatch = 0;
  let flushTimer: unknown;

  const clearFlushTimer = (): void => {
    cancelTimer(flushTimer);
    flushTimer = undefined;
  };

  const resetBuffer = (): void => {
    clearFlushTimer();
    bufferedEvents = [];
    coalescedIndexByKey.clear();
    droppedInCurrentBatch = 0;
  };

  const flush = async (): Promise<void> => {
    clearFlushTimer();
    if (bufferedEvents.length === 0) return;

    const eventsToSend = bufferedEvents;
    const droppedCount = droppedInCurrentBatch;
    bufferedEvents = [];
    coalescedIndexByKey.clear();
    droppedInCurrentBatch = 0;

    if (inner.getState() !== 'connected') {
      return;
    }

    const last = eventsToSend[eventsToSend.length - 1]!;
    wireSends += 1;
    batchesFlushed += 1;
    eventsDelivered += eventsToSend.length;

    await inner.send({
      type: 'event_batch',
      connectionId: last.connectionId,
      timestamp: now(),
      events: eventsToSend,
      droppedCount: droppedCount > 0 ? droppedCount : undefined,
    });
  };

  return {
    flush,
    getMetrics() {
      return {
        wireSends,
        eventsEnqueued,
        eventsDelivered,
        eventsCoalesced,
        batchesFlushed,
      };
    },
    resetMetrics() {
      wireSends = 0;
      eventsEnqueued = 0;
      eventsDelivered = 0;
      eventsCoalesced = 0;
      batchesFlushed = 0;
    },
    setOptions(patch) {
      if (patch.eventBatchWindowMs !== undefined) {
        eventBatchWindowMs = patch.eventBatchWindowMs;
      }
      if (patch.coalesceByCapability !== undefined) {
        coalesceByCapability = patch.coalesceByCapability;
      }
      if (patch.maxBatchSize !== undefined) {
        maxBatchSize = patch.maxBatchSize;
      }
      if (eventBatchWindowMs <= 0 && bufferedEvents.length > 0) {
        void flush();
      }
    },
    connect() {
      return inner.connect();
    },
    disconnect(reason) {
      resetBuffer();
      return inner.disconnect(reason);
    },
    async send(message) {
      if (message.type !== 'event' || eventBatchWindowMs <= 0) {
        wireSends += 1;
        if (message.type === 'event') {
          eventsEnqueued += 1;
          eventsDelivered += 1;
        }
        await inner.send(message);
        return;
      }

      eventsEnqueued += 1;
      if (coalesceByCapability) {
        const key = `${message.capabilityId}::${message.sessionId ?? ''}`;
        const existingIndex = coalescedIndexByKey.get(key);
        if (existingIndex !== undefined) {
          bufferedEvents[existingIndex] = message;
          eventsCoalesced += 1;
          droppedInCurrentBatch += 1;
        } else {
          coalescedIndexByKey.set(key, bufferedEvents.length);
          bufferedEvents.push(message);
        }
      } else {
        bufferedEvents.push(message);
      }

      if (bufferedEvents.length >= maxBatchSize) {
        await flush();
        return;
      }

      if (flushTimer === undefined) {
        flushTimer = scheduleTimer(() => {
          flushTimer = undefined;
          void flush();
        }, eventBatchWindowMs);
      }
    },
    onMessage(listener) {
      return inner.onMessage(listener);
    },
    onStateChange(listener) {
      return inner.onStateChange(listener);
    },
    getState() {
      return inner.getState();
    },
  };
}
