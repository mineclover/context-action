import type {
  CapabilityDescriptor,
  CapabilityInvokeOptions,
  CapabilityInvokeResult,
  CapabilityTraceEntry,
} from './contracts.js';
import {
  type CapabilityError,
  createCapabilityError,
  deserializeCapabilityError,
} from './errors.js';
import type {
  CapabilityMessage,
  CapabilityTransport,
  DiscoverMessage,
  EventBatchMessage,
  EventMessage,
  HandshakeMessage,
  ResponseMessage,
  SnapshotItem,
  SnapshotMessage,
  SubscribeMessage,
} from './messages.js';
import type { CapabilityRegistry } from './registry.js';
import {
  type CapabilityAbortSignal,
  cancelTimer,
  scheduleTimer,
  subscribeAbortSignal,
} from './runtime-env.js';

export interface CapabilityClientOptions {
  readonly transport: CapabilityTransport;
  readonly registry: CapabilityRegistry;
  readonly clientOrigin?: string;
  readonly protocolVersion?: string;
  readonly defaultTimeoutMs?: number;
  readonly dedupeIdempotentInFlight?: boolean;
  readonly enforceLatestWins?: boolean;
  readonly onTrace?: (entry: CapabilityTraceEntry) => void;
  readonly now?: () => number;
}

export interface CapabilityClientMetrics {
  readonly requestsInitiated: number;
  readonly wireRequestsSent: number;
  readonly singleFlightHits: number;
  readonly latestWinsCancelled: number;
  readonly eventsReceived: number;
  readonly eventsDropped: number;
  readonly eventBatchesReceived: number;
}

export interface CapabilitySubscriptionHandle {
  readonly subscriptionId: string;
  unsubscribe(): Promise<void>;
}

export interface CapabilityClient {
  connect(): Promise<string>;
  disconnect(reason?: string): Promise<void>;
  reconnect(): Promise<string>;
  discover(): Promise<readonly CapabilityDescriptor[]>;
  invoke<Input = unknown, Result = unknown>(
    capabilityId: string,
    input: Input,
    options?: CapabilityInvokeOptions,
  ): Promise<CapabilityInvokeResult<Result>>;
  subscribe<Input = unknown, EventPayload = unknown>(
    capabilityId: string,
    input: Input,
    onEvent: (event: EventPayload, meta: { readonly sequence: number; readonly sessionId?: string }) => void,
  ): Promise<CapabilitySubscriptionHandle>;
  getSnapshot(sessionId?: string): Promise<readonly SnapshotItem[]>;
  onEvent(listener: (message: EventMessage) => void): () => void;
  getConnectionId(): string | null;
  getPendingCount(): number;
  getMetrics(): CapabilityClientMetrics;
  resetMetrics(): void;
}

interface PendingRequestEntry {
  readonly requestId: string;
  readonly capabilityId: string;
  readonly idempotent: boolean;
  readonly resolve: (value: CapabilityInvokeResult<any>) => void;
  readonly reject: (error: CapabilityError) => void;
  readonly cleanup: () => void;
}

interface SingleFlightEntry {
  readonly requestId: string;
  readonly capabilityId: string;
  readonly promise: Promise<CapabilityInvokeResult<any>>;
  activeCallers: number;
  readonly cancelUnderlying: () => void;
}

/**
 * Client-side Capability Consumer communicating with Host Gateway over CapabilityTransport.
 */
export function createCapabilityClient(
  options: CapabilityClientOptions,
): CapabilityClient {
  const now = options.now ?? Date.now;
  const protocolVersion = options.protocolVersion ?? 'capability-wire/v1';
  const defaultTimeoutMs = options.defaultTimeoutMs ?? 5000;
  const clientOrigin = options.clientOrigin ?? 'app://local';
  const dedupeIdempotentInFlight = options.dedupeIdempotentInFlight ?? true;
  const enforceLatestWins = options.enforceLatestWins ?? true;

  let connectionId: string | null = null;
  let counter = 0;
  let lastEventSequence = 0;

  let requestsInitiated = 0;
  let wireRequestsSent = 0;
  let singleFlightHits = 0;
  let latestWinsCancelled = 0;
  let eventsReceived = 0;
  let eventsDropped = 0;
  let eventBatchesReceived = 0;

  let pendingHandshake:
    | { resolve: (id: string) => void; reject: (err: CapabilityError) => void }
    | null = null;
  const pendingDiscovers = new Map<
    string,
    { resolve: (items: readonly CapabilityDescriptor[]) => void; reject: (err: CapabilityError) => void }
  >();
  const pendingRequests = new Map<string, PendingRequestEntry>();
  const settledRequests = new Set<string>();
  const singleFlightEntries = new Map<string, SingleFlightEntry>();
  const latestWinsInFlight = new Map<
    string,
    { readonly requestId: string; readonly cancelSuperseded: () => void }
  >();
  const pendingSnapshots = new Map<
    string,
    { resolve: (items: readonly SnapshotItem[]) => void; reject: (err: CapabilityError) => void }
  >();
  const pendingSubscriptions = new Map<
    string,
    { resolve: () => void; reject: (err: CapabilityError) => void }
  >();
  const subscriptionCallbacks = new Map<
    string,
    {
      readonly capabilityId: string;
      readonly callback: (payload: any, meta: { readonly sequence: number; readonly sessionId?: string }) => void;
    }
  >();
  const globalEventListeners = new Set<(message: EventMessage) => void>();

  const nextId = (prefix: string): string => {
    counter += 1;
    return `${prefix}-${counter}`;
  };

  const trace = (entry: Omit<CapabilityTraceEntry, 'timestamp'>): void => {
    options.onTrace?.({
      ...entry,
      timestamp: now(),
    });
  };

  const attachCallerToSingleFlight = <R>(
    entry: SingleFlightEntry,
    signal: CapabilityAbortSignal | undefined,
    actionId: string | undefined,
  ): Promise<CapabilityInvokeResult<R>> => {
    if (!signal) {
      return entry.promise as Promise<CapabilityInvokeResult<R>>;
    }
    return new Promise<CapabilityInvokeResult<R>>((resolve, reject) => {
      let callerSettled = false;
      const unsubCallerAbort = subscribeAbortSignal(signal, () => {
        if (callerSettled) return;
        callerSettled = true;
        unsubCallerAbort();
        entry.activeCallers = Math.max(0, entry.activeCallers - 1);
        if (entry.activeCallers === 0) {
          entry.cancelUnderlying();
        }
        reject(
          createCapabilityError('cancelled', `Capability "${entry.capabilityId}" was cancelled.`, {
            capabilityId: entry.capabilityId,
            requestId: entry.requestId,
            actionId,
          }),
        );
      });

      void entry.promise.then(
        (res) => {
          if (callerSettled) return;
          callerSettled = true;
          unsubCallerAbort();
          resolve(res as CapabilityInvokeResult<R>);
        },
        (err) => {
          if (callerSettled) return;
          callerSettled = true;
          unsubCallerAbort();
          reject(err);
        },
      );
    });
  };

  const rejectAllPendingOnDisconnect = (reason?: string): void => {
    if (pendingHandshake) {
      const h = pendingHandshake;
      pendingHandshake = null;
      h.reject(createCapabilityError('disconnected', reason ?? 'Disconnected before handshake completed.'));
    }
    for (const [reqId, pending] of [...pendingRequests.entries()]) {
      const code = pending.idempotent ? 'disconnected' : 'outcome_unknown';
      pending.reject(
        createCapabilityError(
          code,
          pending.idempotent
            ? `Transport disconnected during "${pending.capabilityId}": ${reason ?? 'disconnected'}`
            : `Transport disconnected during non-idempotent "${pending.capabilityId}"; execution outcome is unknown.`,
          {
            capabilityId: pending.capabilityId,
            requestId: reqId,
            outcomeKnown: pending.idempotent,
            retryable: pending.idempotent,
          },
        ),
      );
    }
    for (const [id, entry] of pendingDiscovers.entries()) {
      pendingDiscovers.delete(id);
      entry.reject(createCapabilityError('disconnected', reason ?? 'Transport disconnected.'));
    }
    for (const [id, entry] of pendingSnapshots.entries()) {
      pendingSnapshots.delete(id);
      entry.reject(createCapabilityError('disconnected', reason ?? 'Transport disconnected.'));
    }
    for (const [id, entry] of pendingSubscriptions.entries()) {
      pendingSubscriptions.delete(id);
      entry.reject(createCapabilityError('disconnected', reason ?? 'Transport disconnected.'));
    }
  };

  const handleHandshakeAck = (message: HandshakeMessage): void => {
    if (message.phase !== 'ack' || !pendingHandshake) return;
    const target = pendingHandshake;
    pendingHandshake = null;
    if (!message.accepted) {
      target.reject(createCapabilityError('forbidden', message.reason ?? 'Handshake rejected by host.'));
      return;
    }
    connectionId = message.connectionId;
    trace({
      stage: 'handshake',
      connectionId,
      detail: `Client bound to connection "${connectionId}"`,
    });
    target.resolve(connectionId);
  };

  const handleDiscoverResult = (message: DiscoverMessage): void => {
    if (message.phase !== 'result' || !message.requestId) return;
    const entry = pendingDiscovers.get(message.requestId);
    if (!entry) return;
    pendingDiscovers.delete(message.requestId);
    entry.resolve(message.capabilities ?? []);
  };

  const handleResponse = (message: ResponseMessage): void => {
    const pending = pendingRequests.get(message.requestId);
    if (!pending) {
      if (settledRequests.has(message.requestId)) {
        trace({
          stage: 'late_response_ignored',
          capabilityId: message.capabilityId,
          requestId: message.requestId,
          connectionId: message.connectionId,
          detail: 'Ignored late response for already settled request',
        });
      }
      return;
    }

    if (!message.ok) {
      const error = deserializeCapabilityError(message.error);
      trace({
        stage: 'error',
        capabilityId: message.capabilityId,
        requestId: message.requestId,
        actionId: message.actionId,
        connectionId: message.connectionId,
        errorCode: error.code,
        detail: error.message,
      });
      pending.reject(error);
      return;
    }

    const contract = options.registry.get(message.capabilityId);
    if (contract) {
      const validated = contract.result.validate(message.result);
      if (!validated.ok) {
        const schemaError = createCapabilityError(
          'execution_failed',
          `Response schema mismatch for "${message.capabilityId}": ${validated.issues.join('; ')}`,
          {
            capabilityId: message.capabilityId,
            requestId: message.requestId,
            issues: validated.issues,
          },
        );
        trace({
          stage: 'error',
          capabilityId: message.capabilityId,
          requestId: message.requestId,
          errorCode: schemaError.code,
          detail: schemaError.message,
        });
        pending.reject(schemaError);
        return;
      }
    }

    trace({
      stage: 'response_received',
      capabilityId: message.capabilityId,
      requestId: message.requestId,
      actionId: message.actionId,
      connectionId: message.connectionId,
      sessionId: message.sessionId,
    });

    pending.resolve({
      capabilityId: message.capabilityId,
      contractVersion: message.contractVersion,
      requestId: message.requestId,
      connectionId: message.connectionId,
      actionId: message.actionId,
      sessionId: message.sessionId,
      result: message.result,
    });
  };

  const handleSubscribeAck = (message: SubscribeMessage): void => {
    if (message.phase !== 'ack') return;
    const entry = pendingSubscriptions.get(message.subscriptionId);
    if (!entry) return;
    pendingSubscriptions.delete(message.subscriptionId);
    if (!message.ok) {
      subscriptionCallbacks.delete(message.subscriptionId);
      entry.reject(deserializeCapabilityError(message.error));
      return;
    }
    entry.resolve();
  };

  const handleSnapshotResult = (message: SnapshotMessage): void => {
    if (message.phase !== 'result') return;
    const entry = pendingSnapshots.get(message.requestId);
    if (!entry) return;
    pendingSnapshots.delete(message.requestId);
    if (message.error) {
      entry.reject(deserializeCapabilityError(message.error));
      return;
    }
    trace({
      stage: 'snapshot_restored',
      requestId: message.requestId,
      connectionId: message.connectionId,
      detail: `Restored ${message.sessions?.length ?? 0} host session(s)`,
    });
    entry.resolve(message.sessions ?? []);
  };

  const handleEvent = (message: EventMessage): void => {
    if (message.sequence <= lastEventSequence) {
      eventsDropped += 1;
      trace({
        stage: 'event_dropped',
        capabilityId: message.capabilityId,
        sequence: message.sequence,
        connectionId: message.connectionId,
        detail: `Dropped duplicate or out-of-order event (seq=${message.sequence}, last=${lastEventSequence})`,
      });
      return;
    }
    const contract = options.registry.get(message.capabilityId);
    if (contract?.event) {
      const checked = contract.event.validate(message.payload);
      if (!checked.ok) {
        eventsDropped += 1;
        trace({
          stage: 'event_dropped',
          capabilityId: message.capabilityId,
          sequence: message.sequence,
          detail: `Dropped malformed event: ${checked.issues.join('; ')}`,
        });
        return;
      }
    }
    lastEventSequence = message.sequence;
    eventsReceived += 1;
    trace({
      stage: 'event_received',
      capabilityId: message.capabilityId,
      sessionId: message.sessionId,
      sequence: message.sequence,
      connectionId: message.connectionId,
    });
    for (const sub of subscriptionCallbacks.values()) {
      if (sub.capabilityId === message.capabilityId) {
        sub.callback(message.payload, {
          sequence: message.sequence,
          sessionId: message.sessionId,
        });
      }
    }
    for (const listener of [...globalEventListeners]) {
      listener(message);
    }
  };

  const handleEventBatch = (message: EventBatchMessage): void => {
    eventBatchesReceived += 1;
    trace({
      stage: 'event_batch_received',
      connectionId: message.connectionId,
      detail: `Unpacking batch of ${message.events.length} event(s)${
        message.droppedCount ? ` (${message.droppedCount} coalesced on host)` : ''
      }`,
    });
    for (const ev of message.events) {
      handleEvent(ev);
    }
  };

  options.transport.onMessage((message: CapabilityMessage) => {
    switch (message.type) {
      case 'handshake':
        handleHandshakeAck(message);
        break;
      case 'discover':
        handleDiscoverResult(message);
        break;
      case 'response':
        handleResponse(message);
        break;
      case 'subscribe':
        handleSubscribeAck(message);
        break;
      case 'snapshot':
        handleSnapshotResult(message);
        break;
      case 'event':
        handleEvent(message);
        break;
      case 'event_batch':
        handleEventBatch(message);
        break;
      default:
        break;
    }
  });

  options.transport.onStateChange((state, reason) => {
    if (state === 'disconnected') {
      connectionId = null;
      rejectAllPendingOnDisconnect(reason);
    }
  });

  const performConnect = async (): Promise<string> => {
    if (options.transport.getState() === 'disconnected') {
      await options.transport.connect();
    }
    return new Promise<string>((resolve, reject) => {
      pendingHandshake = { resolve, reject };
      void options.transport
        .send({
          type: 'handshake',
          phase: 'init',
          connectionId: 'pending',
          protocolVersion,
          clientOrigin,
          timestamp: now(),
        })
        .catch((err) => {
          pendingHandshake = null;
          reject(
            createCapabilityError(
              'disconnected',
              err instanceof Error ? err.message : String(err),
            ),
          );
        });
    });
  };

  return {
    connect: performConnect,
    async disconnect(reason) {
      connectionId = null;
      subscriptionCallbacks.clear();
      await options.transport.disconnect(reason);
    },
    async reconnect() {
      connectionId = null;
      lastEventSequence = 0;
      subscriptionCallbacks.clear();
      if (options.transport.getState() !== 'disconnected') {
        await options.transport.disconnect('Client reload/reconnect');
      }
      return performConnect();
    },
    async discover() {
      if (!connectionId) {
        throw createCapabilityError('disconnected', 'CapabilityClient is not connected.');
      }
      const requestId = nextId('disc');
      return new Promise<readonly CapabilityDescriptor[]>((resolve, reject) => {
        pendingDiscovers.set(requestId, { resolve, reject });
        void options.transport
          .send({
            type: 'discover',
            phase: 'query',
            connectionId: connectionId!,
            requestId,
            clientOrigin,
            timestamp: now(),
          })
          .catch((err) => {
            pendingDiscovers.delete(requestId);
            reject(createCapabilityError('disconnected', String(err)));
          });
      });
    },
    async invoke<Input, Result>(
      capabilityId: string,
      input: Input,
      invokeOptions: CapabilityInvokeOptions = {},
    ): Promise<CapabilityInvokeResult<Result>> {
      const contract = options.registry.get(capabilityId);
      if (!contract) {
        throw createCapabilityError('unsupported', `Capability "${capabilityId}" is not registered.`, {
          capabilityId,
          actionId: invokeOptions.actionId,
        });
      }

      const parsedInput = contract.input.validate(input);
      if (!parsedInput.ok) {
        throw createCapabilityError(
          'invalid_input',
          `Invalid input for "${capabilityId}": ${parsedInput.issues.join('; ')}`,
          {
            capabilityId,
            actionId: invokeOptions.actionId,
            issues: parsedInput.issues,
          },
        );
      }

      if (!connectionId || options.transport.getState() !== 'connected') {
        throw createCapabilityError(
          'disconnected',
          `CapabilityClient is disconnected when invoking "${capabilityId}".`,
          { capabilityId, actionId: invokeOptions.actionId },
        );
      }

      if (invokeOptions.signal?.aborted) {
        throw createCapabilityError('cancelled', `Invocation of "${capabilityId}" was aborted before send.`, {
          capabilityId,
          actionId: invokeOptions.actionId,
        });
      }

      const activeConnId = connectionId;
      const timeoutMs = invokeOptions.timeoutMs ?? contract.execution.timeoutMs ?? defaultTimeoutMs;
      const idempotent = contract.execution.idempotent;
      requestsInitiated += 1;

      const canSingleFlight =
        dedupeIdempotentInFlight
        && idempotent
        && contract.execution.concurrency !== 'latest-wins';
      const singleFlightKey = canSingleFlight
        ? `${capabilityId}::${contract.version}::${invokeOptions.sessionId ?? ''}::${JSON.stringify(parsedInput.value)}`
        : null;

      if (singleFlightKey) {
        const existingEntry = singleFlightEntries.get(singleFlightKey);
        if (existingEntry) {
          existingEntry.activeCallers += 1;
          singleFlightHits += 1;
          trace({
            stage: 'request_coalesced',
            capabilityId,
            actionId: invokeOptions.actionId,
            sessionId: invokeOptions.sessionId,
            connectionId: activeConnId,
            detail: 'Reused in-flight idempotent capability promise (single-flight)',
          });
          return attachCallerToSingleFlight<Result>(
            existingEntry,
            invokeOptions.signal,
            invokeOptions.actionId,
          );
        }
      }

      if (enforceLatestWins && contract.execution.concurrency === 'latest-wins') {
        const prevLatest = latestWinsInFlight.get(capabilityId);
        if (prevLatest) {
          latestWinsInFlight.delete(capabilityId);
          prevLatest.cancelSuperseded();
        }
      }

      const requestId = nextId('req');
      let cancelUnderlying = (): void => {};

      const invokePromise = new Promise<CapabilityInvokeResult<Result>>((resolve, reject) => {
        let timerHandle: unknown;
        let unsubAbort: () => void = () => {};
        let settled = false;

        const cleanup = (): void => {
          cancelTimer(timerHandle);
          unsubAbort();
          if (latestWinsInFlight.get(capabilityId)?.requestId === requestId) {
            latestWinsInFlight.delete(capabilityId);
          }
          if (singleFlightKey && singleFlightEntries.get(singleFlightKey)?.requestId === requestId) {
            singleFlightEntries.delete(singleFlightKey);
          }
        };

        const settleResolve = (value: CapabilityInvokeResult<Result>): void => {
          if (settled) return;
          settled = true;
          cleanup();
          pendingRequests.delete(requestId);
          settledRequests.add(requestId);
          resolve(value);
        };

        const settleReject = (error: CapabilityError): void => {
          if (settled) return;
          settled = true;
          cleanup();
          pendingRequests.delete(requestId);
          settledRequests.add(requestId);
          reject(error);
        };

        pendingRequests.set(requestId, {
          requestId,
          capabilityId,
          idempotent,
          resolve: settleResolve as (value: CapabilityInvokeResult<any>) => void,
          reject: settleReject,
          cleanup,
        });

        if (enforceLatestWins && contract.execution.concurrency === 'latest-wins') {
          latestWinsInFlight.set(capabilityId, {
            requestId,
            cancelSuperseded: () => {
              latestWinsCancelled += 1;
              trace({
                stage: 'cancel_sent',
                capabilityId,
                requestId,
                actionId: invokeOptions.actionId,
                connectionId: activeConnId,
                detail: 'Superseded by newer latest-wins request',
              });
              if (connectionId && options.transport.getState() === 'connected') {
                void options.transport
                  .send({
                    type: 'cancel',
                    connectionId,
                    requestId,
                    capabilityId,
                    sessionId: invokeOptions.sessionId,
                    reason: 'Superseded by latest-wins request',
                    timestamp: now(),
                  })
                  .catch(() => {});
              }
              settleReject(
                createCapabilityError(
                  'cancelled',
                  `Capability "${capabilityId}" was superseded by a newer latest-wins request.`,
                  {
                    capabilityId,
                    requestId,
                    actionId: invokeOptions.actionId,
                  },
                ),
              );
            },
          });
        }

        if (timeoutMs > 0) {
          timerHandle = scheduleTimer(() => {
            const timeoutError = createCapabilityError(
              'timeout',
              `Capability "${capabilityId}" timed out after ${timeoutMs}ms.`,
              {
                capabilityId,
                requestId,
                actionId: invokeOptions.actionId,
                outcomeKnown: idempotent,
                retryable: idempotent,
              },
            );
            trace({
              stage: 'error',
              capabilityId,
              requestId,
              actionId: invokeOptions.actionId,
              connectionId: activeConnId,
              errorCode: 'timeout',
              detail: timeoutError.message,
            });
            settleReject(timeoutError);
          }, timeoutMs);
        }

        cancelUnderlying = (): void => {
          trace({
            stage: 'cancel_sent',
            capabilityId,
            requestId,
            actionId: invokeOptions.actionId,
            connectionId: activeConnId,
          });
          if (connectionId && options.transport.getState() === 'connected') {
            void options.transport
              .send({
                type: 'cancel',
                connectionId,
                requestId,
                capabilityId,
                sessionId: invokeOptions.sessionId,
                reason: 'Aborted via signal',
                timestamp: now(),
              })
              .catch(() => {});
          }
          settleReject(
            createCapabilityError('cancelled', `Capability "${capabilityId}" was cancelled.`, {
              capabilityId,
              requestId,
              actionId: invokeOptions.actionId,
            }),
          );
        };

        if (!singleFlightKey) {
          unsubAbort = subscribeAbortSignal(invokeOptions.signal, cancelUnderlying);
        }

        trace({
          stage: 'request_sent',
          capabilityId,
          requestId,
          actionId: invokeOptions.actionId,
          sessionId: invokeOptions.sessionId,
          connectionId: activeConnId,
        });

        wireRequestsSent += 1;

        void options.transport
          .send({
            type: 'request',
            connectionId: activeConnId,
            requestId,
            actionId: invokeOptions.actionId,
            sessionId: invokeOptions.sessionId,
            capabilityId,
            contractVersion: contract.version,
            clientOrigin,
            timestamp: now(),
            input: parsedInput.value,
          })
          .catch((err) => {
            const code = idempotent ? 'disconnected' : 'outcome_unknown';
            settleReject(
              createCapabilityError(
                code,
                `Failed sending "${capabilityId}": ${err instanceof Error ? err.message : String(err)}`,
                {
                  capabilityId,
                  requestId,
                  actionId: invokeOptions.actionId,
                  outcomeKnown: idempotent,
                },
              ),
            );
          });
      });

      if (singleFlightKey) {
        void invokePromise.catch(() => {});
        const entry: SingleFlightEntry = {
          requestId,
          capabilityId,
          promise: invokePromise,
          activeCallers: 1,
          cancelUnderlying,
        };
        singleFlightEntries.set(singleFlightKey, entry);
        return attachCallerToSingleFlight<Result>(
          entry,
          invokeOptions.signal,
          invokeOptions.actionId,
        );
      }

      return invokePromise;
    },
    async subscribe(capabilityId, input, onEvent) {
      const contract = options.registry.get(capabilityId);
      if (!contract) {
        throw createCapabilityError('unsupported', `Capability "${capabilityId}" is not registered.`);
      }
      if (!connectionId || options.transport.getState() !== 'connected') {
        throw createCapabilityError('disconnected', 'CapabilityClient is not connected.');
      }
      const subscriptionId = nextId('sub');
      const requestId = nextId('subreq');
      const activeConnId = connectionId;

      subscriptionCallbacks.set(subscriptionId, {
        capabilityId,
        callback: onEvent,
      });

      await new Promise<void>((resolve, reject) => {
        pendingSubscriptions.set(subscriptionId, { resolve, reject });
        void options.transport
          .send({
            type: 'subscribe',
            phase: 'request',
            connectionId: activeConnId,
            capabilityId,
            contractVersion: contract.version,
            subscriptionId,
            requestId,
            input,
            clientOrigin,
            timestamp: now(),
          })
          .catch((err) => {
            pendingSubscriptions.delete(subscriptionId);
            subscriptionCallbacks.delete(subscriptionId);
            reject(createCapabilityError('disconnected', String(err)));
          });
      });

      return {
        subscriptionId,
        async unsubscribe() {
          subscriptionCallbacks.delete(subscriptionId);
          if (connectionId && options.transport.getState() === 'connected') {
            try {
              await options.transport.send({
                type: 'unsubscribe',
                connectionId,
                subscriptionId,
                capabilityId,
                timestamp: now(),
              });
            } catch {
              // Transport disconnected during teardown; host cleans up subscriptions on disconnect.
            }
          }
        },
      };
    },
    async getSnapshot(sessionId) {
      if (!connectionId || options.transport.getState() !== 'connected') {
        throw createCapabilityError('disconnected', 'CapabilityClient is not connected.');
      }
      const requestId = nextId('snap');
      trace({
        stage: 'snapshot_requested',
        requestId,
        sessionId,
        connectionId,
      });
      return new Promise<readonly SnapshotItem[]>((resolve, reject) => {
        pendingSnapshots.set(requestId, { resolve, reject });
        void options.transport
          .send({
            type: 'snapshot',
            phase: 'query',
            connectionId: connectionId!,
            requestId,
            sessionId,
            clientOrigin,
            timestamp: now(),
          })
          .catch((err) => {
            pendingSnapshots.delete(requestId);
            reject(createCapabilityError('disconnected', String(err)));
          });
      });
    },
    onEvent(listener) {
      globalEventListeners.add(listener);
      return () => globalEventListeners.delete(listener);
    },
    getConnectionId() {
      return connectionId;
    },
    getPendingCount() {
      return pendingRequests.size;
    },
    getMetrics() {
      return {
        requestsInitiated,
        wireRequestsSent,
        singleFlightHits,
        latestWinsCancelled,
        eventsReceived,
        eventsDropped,
        eventBatchesReceived,
      };
    },
    resetMetrics() {
      requestsInitiated = 0;
      wireRequestsSent = 0;
      singleFlightHits = 0;
      latestWinsCancelled = 0;
      eventsReceived = 0;
      eventsDropped = 0;
      eventBatchesReceived = 0;
    },
  };
}
