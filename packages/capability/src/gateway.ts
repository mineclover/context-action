import type { CapabilityTraceEntry } from './contracts.js';
import {
  type CapabilityError,
  createCapabilityError,
  serializeCapabilityError,
} from './errors.js';
import type {
  CancelMessage,
  CapabilityMessage,
  CapabilityTransport,
  DiscoverMessage,
  HandshakeMessage,
  RequestMessage,
  SnapshotMessage,
  SubscribeMessage,
  UnsubscribeMessage,
} from './messages.js';
import type { CapabilityProvider } from './registry.js';
import {
  type CapabilityAuthorizer,
  type CapabilityRegistry,
  createDefaultCapabilityAuthorizer,
} from './registry.js';
import {
  type CapabilityAbortController,
  createCapabilityAbortController,
} from './runtime-env.js';
import {
  type CapabilitySessionManager,
  createCapabilitySessionManager,
} from './session.js';

export interface CapabilityGatewayOptions {
  readonly transport: CapabilityTransport;
  readonly registry: CapabilityRegistry;
  readonly providers: readonly CapabilityProvider<any, any, any, any>[];
  readonly authorizer?: CapabilityAuthorizer;
  readonly sessionManager?: CapabilitySessionManager;
  readonly protocolVersion?: string;
  readonly onTrace?: (entry: CapabilityTraceEntry) => void;
  readonly now?: () => number;
}

export interface CapabilityGateway {
  start(): Promise<void>;
  stop(reason?: string): Promise<void>;
  emitEvent(
    capabilityId: string,
    payload: unknown,
    options?: { readonly sessionId?: string },
  ): Promise<number>;
  getActiveConnectionId(): string | null;
  getSessionManager(): CapabilitySessionManager;
}

/**
 * Host-side Capability Gateway enforcing wire validation, connection identity,
 * origin checks, host authorization/OS permissions, cancellation, and session survival.
 */
export function createCapabilityGateway(
  options: CapabilityGatewayOptions,
): CapabilityGateway {
  const now = options.now ?? Date.now;
  const protocolVersion = options.protocolVersion ?? 'capability-wire/v1';
  const sessionManager = options.sessionManager ?? createCapabilitySessionManager(now);
  const authorizer = options.authorizer ?? createDefaultCapabilityAuthorizer();
  const providerMap = new Map<string, CapabilityProvider<any, any, any, any>>();
  const activeRequests = new Map<string, CapabilityAbortController>();
  const cancelledRequestIds = new Set<string>();
  const activeSubscriptions = new Map<
    string,
    { readonly controller: CapabilityAbortController; readonly cleanup?: () => void }
  >();

  for (const provider of options.providers) {
    options.registry.register(provider.contract);
    providerMap.set(provider.contract.id, provider);
  }

  let activeConnectionId: string | null = null;
  let connectionSeq = 0;
  let eventSequence = 0;
  let unsubMessage: (() => void) | null = null;
  let unsubState: (() => void) | null = null;

  const trace = (entry: Omit<CapabilityTraceEntry, 'timestamp'>): void => {
    options.onTrace?.({
      ...entry,
      timestamp: now(),
    });
  };

  const cleanupSubscriptions = (): void => {
    for (const [subId, entry] of activeSubscriptions.entries()) {
      entry.controller.abort('Transport disconnected');
      try {
        entry.cleanup?.();
      } finally {
        activeSubscriptions.delete(subId);
      }
    }
    for (const [reqId, controller] of activeRequests.entries()) {
      controller.abort('Transport disconnected');
      activeRequests.delete(reqId);
    }
  };

  const emitEvent = async (
    capabilityId: string,
    payload: unknown,
    eventOptions: { readonly sessionId?: string } = {},
  ): Promise<number> => {
    const contract = options.registry.get(capabilityId);
    if (!contract) {
      throw createCapabilityError('unsupported', `Cannot emit event for unknown capability "${capabilityId}".`, {
        capabilityId,
      });
    }
    if (contract.event) {
      const checked = contract.event.validate(payload);
      if (!checked.ok) {
        throw createCapabilityError(
          'invalid_input',
          `Invalid event payload for "${capabilityId}": ${checked.issues.join('; ')}`,
          { capabilityId, issues: checked.issues },
        );
      }
    }
    eventSequence += 1;
    const seq = eventSequence;
    if (eventOptions.sessionId) {
      sessionManager.update(eventOptions.sessionId, { lastSequence: seq });
    }
    if (activeConnectionId && options.transport.getState() === 'connected') {
      await options.transport.send({
        type: 'event',
        connectionId: activeConnectionId,
        capabilityId,
        contractVersion: contract.version,
        sessionId: eventOptions.sessionId,
        sequence: seq,
        timestamp: now(),
        payload,
      });
    }
    return seq;
  };

  const sendErrorResponse = async (
    request: RequestMessage,
    error: CapabilityError,
  ): Promise<void> => {
    trace({
      stage: 'gateway_rejected',
      capabilityId: request.capabilityId,
      requestId: request.requestId,
      actionId: request.actionId,
      connectionId: request.connectionId,
      errorCode: error.code,
      detail: error.message,
    });
    if (options.transport.getState() !== 'connected') return;
    await options.transport.send({
      type: 'response',
      connectionId: request.connectionId,
      requestId: request.requestId,
      actionId: request.actionId,
      sessionId: request.sessionId,
      capabilityId: request.capabilityId,
      contractVersion: request.contractVersion,
      timestamp: now(),
      ok: false,
      error: serializeCapabilityError(error),
    });
  };

  const handleHandshake = async (message: HandshakeMessage): Promise<void> => {
    if (message.phase !== 'init') return;
    cleanupSubscriptions();
    sessionManager.clearVolatileSessions();
    connectionSeq += 1;
    activeConnectionId = `conn-${connectionSeq}`;
    trace({
      stage: 'handshake',
      connectionId: activeConnectionId,
      detail: `Accepted client handshake (protocol=${message.protocolVersion})`,
    });
    await options.transport.send({
      type: 'handshake',
      phase: 'ack',
      connectionId: activeConnectionId,
      protocolVersion,
      accepted: true,
      timestamp: now(),
    });
  };

  const handleDiscover = async (message: DiscoverMessage): Promise<void> => {
    if (message.phase !== 'query') return;
    if (!activeConnectionId || message.connectionId !== activeConnectionId) {
      return;
    }
    const availabilityMap = new Map<string, { readonly supported: boolean; readonly reason?: string }>();
    for (const [id, provider] of providerMap.entries()) {
      if (provider.checkAvailability) {
        availabilityMap.set(id, await provider.checkAvailability());
      }
    }
    trace({
      stage: 'discover',
      connectionId: activeConnectionId,
      requestId: message.requestId,
      detail: `Advertising ${providerMap.size} capabilities`,
    });
    await options.transport.send({
      type: 'discover',
      phase: 'result',
      connectionId: activeConnectionId,
      requestId: message.requestId,
      timestamp: now(),
      capabilities: options.registry.toDescriptors(availabilityMap),
    });
  };

  const handleRequest = async (message: RequestMessage): Promise<void> => {
    trace({
      stage: 'gateway_received',
      capabilityId: message.capabilityId,
      requestId: message.requestId,
      actionId: message.actionId,
      connectionId: message.connectionId,
    });

    if (!activeConnectionId || message.connectionId !== activeConnectionId) {
      await sendErrorResponse(
        message,
        createCapabilityError(
          'forbidden',
          `Rejected request from inactive/stale connection "${message.connectionId}".`,
          { capabilityId: message.capabilityId, requestId: message.requestId },
        ),
      );
      return;
    }

    const provider = providerMap.get(message.capabilityId);
    const contract = options.registry.get(message.capabilityId);
    if (!provider || !contract) {
      await sendErrorResponse(
        message,
        createCapabilityError(
          'unsupported',
          `Capability "${message.capabilityId}" is not registered on host.`,
          { capabilityId: message.capabilityId, requestId: message.requestId },
        ),
      );
      return;
    }

    if (contract.version !== message.contractVersion) {
      await sendErrorResponse(
        message,
        createCapabilityError(
          'invalid_input',
          `Contract version mismatch for "${message.capabilityId}": expected "${contract.version}", got "${message.contractVersion}".`,
          {
            capabilityId: message.capabilityId,
            requestId: message.requestId,
            contractVersion: message.contractVersion,
          },
        ),
      );
      return;
    }

    if (provider.checkAvailability) {
      const availability = await provider.checkAvailability();
      if (!availability.supported) {
        await sendErrorResponse(
          message,
          createCapabilityError(
            'unsupported',
            availability.reason ?? `Capability "${message.capabilityId}" is unsupported in this host.`,
            { capabilityId: message.capabilityId, requestId: message.requestId },
          ),
        );
        return;
      }
    }

    const parsedInput = contract.input.validate(message.input);
    if (!parsedInput.ok) {
      await sendErrorResponse(
        message,
        createCapabilityError(
          'invalid_input',
          `Invalid input for "${message.capabilityId}": ${parsedInput.issues.join('; ')}`,
          {
            capabilityId: message.capabilityId,
            requestId: message.requestId,
            issues: parsedInput.issues,
          },
        ),
      );
      return;
    }

    const auth = await authorizer.authorize({
      contract,
      connectionId: message.connectionId,
      activeConnectionId,
      clientOrigin: message.clientOrigin,
      requestId: message.requestId,
      actionId: message.actionId,
      input: parsedInput.value,
    });
    if (!auth.allowed) {
      await sendErrorResponse(
        message,
        createCapabilityError(auth.code, auth.reason, {
          capabilityId: message.capabilityId,
          requestId: message.requestId,
          actionId: message.actionId,
        }),
      );
      return;
    }

    if (cancelledRequestIds.has(message.requestId)) {
      cancelledRequestIds.delete(message.requestId);
      await sendErrorResponse(
        message,
        createCapabilityError(
          'cancelled',
          `Request "${message.requestId}" was cancelled prior to execution.`,
          {
            capabilityId: message.capabilityId,
            requestId: message.requestId,
            actionId: message.actionId,
          },
        ),
      );
      return;
    }

    trace({
      stage: 'gateway_authorized',
      capabilityId: message.capabilityId,
      requestId: message.requestId,
      actionId: message.actionId,
      connectionId: message.connectionId,
    });

    const controller = createCapabilityAbortController();
    activeRequests.set(message.requestId, controller);

    trace({
      stage: 'provider_started',
      capabilityId: message.capabilityId,
      requestId: message.requestId,
      actionId: message.actionId,
      connectionId: message.connectionId,
    });

    try {
      const rawResult = await provider.execute(parsedInput.value, {
        requestId: message.requestId,
        connectionId: message.connectionId,
        actionId: message.actionId,
        sessionId: message.sessionId,
        clientOrigin: message.clientOrigin,
        signal: controller.signal,
        sessionManager,
        emitEvent: async (payload, sessionId) => {
          await emitEvent(message.capabilityId, payload, { sessionId: sessionId ?? message.sessionId });
        },
      });

      const parsedResult = contract.result.validate(rawResult);
      if (!parsedResult.ok) {
        await sendErrorResponse(
          message,
          createCapabilityError(
            'execution_failed',
            `Provider result failed contract validation for "${message.capabilityId}": ${parsedResult.issues.join('; ')}`,
            {
              capabilityId: message.capabilityId,
              requestId: message.requestId,
              issues: parsedResult.issues,
            },
          ),
        );
        return;
      }

      trace({
        stage: 'provider_completed',
        capabilityId: message.capabilityId,
        requestId: message.requestId,
        actionId: message.actionId,
        connectionId: message.connectionId,
      });

      if (options.transport.getState() === 'connected') {
        await options.transport.send({
          type: 'response',
          connectionId: message.connectionId,
          requestId: message.requestId,
          actionId: message.actionId,
          sessionId: message.sessionId,
          capabilityId: message.capabilityId,
          contractVersion: contract.version,
          timestamp: now(),
          ok: true,
          result: parsedResult.value,
        });
      }
    } catch (error) {
      const capabilityError =
        error instanceof Error && 'code' in error
          ? (error as CapabilityError)
          : createCapabilityError(
              controller.signal.aborted ? 'cancelled' : 'execution_failed',
              error instanceof Error ? error.message : String(error),
              {
                capabilityId: message.capabilityId,
                requestId: message.requestId,
                actionId: message.actionId,
              },
            );
      await sendErrorResponse(message, capabilityError);
    } finally {
      activeRequests.delete(message.requestId);
      cancelledRequestIds.delete(message.requestId);
    }
  };

  const handleCancel = async (message: CancelMessage): Promise<void> => {
    if (!activeConnectionId || message.connectionId !== activeConnectionId) return;
    cancelledRequestIds.add(message.requestId);
    const controller = activeRequests.get(message.requestId);
    if (controller) {
      controller.abort(message.reason ?? 'Cancelled by client');
    }
    if (message.capabilityId) {
      const provider = providerMap.get(message.capabilityId);
      await provider?.cancel?.(message.requestId, {
        sessionId: message.sessionId,
        reason: message.reason,
      });
    }
  };

  const handleSubscribe = async (message: SubscribeMessage): Promise<void> => {
    if (message.phase !== 'request') return;
    const sendSubAck = async (ok: boolean, error?: CapabilityError): Promise<void> => {
      if (options.transport.getState() !== 'connected') return;
      await options.transport.send({
        type: 'subscribe',
        phase: 'ack',
        connectionId: message.connectionId,
        capabilityId: message.capabilityId,
        contractVersion: message.contractVersion,
        subscriptionId: message.subscriptionId,
        requestId: message.requestId,
        timestamp: now(),
        ok,
        error: error ? serializeCapabilityError(error) : undefined,
      });
    };

    if (!activeConnectionId || message.connectionId !== activeConnectionId) {
      await sendSubAck(
        false,
        createCapabilityError('forbidden', `Invalid connection "${message.connectionId}" for subscribe.`),
      );
      return;
    }

    const provider = providerMap.get(message.capabilityId);
    const contract = options.registry.get(message.capabilityId);
    if (!provider || !contract || !provider.subscribe) {
      await sendSubAck(
        false,
        createCapabilityError('unsupported', `Capability "${message.capabilityId}" does not support subscribe.`),
      );
      return;
    }

    if (contract.version !== message.contractVersion) {
      await sendSubAck(
        false,
        createCapabilityError('invalid_input', `Contract version mismatch for "${message.capabilityId}".`),
      );
      return;
    }

    const parsedInput = contract.input.validate(message.input ?? {});
    if (!parsedInput.ok) {
      await sendSubAck(
        false,
        createCapabilityError('invalid_input', parsedInput.issues.join('; ')),
      );
      return;
    }

    const auth = await authorizer.authorize({
      contract,
      connectionId: message.connectionId,
      activeConnectionId,
      clientOrigin: message.clientOrigin,
      requestId: message.requestId,
      input: parsedInput.value,
    });
    if (!auth.allowed) {
      await sendSubAck(false, createCapabilityError(auth.code, auth.reason));
      return;
    }

    const controller = createCapabilityAbortController();
    const cleanup = await provider.subscribe(parsedInput.value, {
      subscriptionId: message.subscriptionId,
      connectionId: message.connectionId,
      signal: controller.signal,
      sessionManager,
      emitEvent: async (payload, sessionId) => {
        await emitEvent(message.capabilityId, payload, { sessionId });
      },
    });
    activeSubscriptions.set(message.subscriptionId, {
      controller,
      cleanup: typeof cleanup === 'function' ? cleanup : undefined,
    });
    await sendSubAck(true);
  };

  const handleUnsubscribe = async (message: UnsubscribeMessage): Promise<void> => {
    if (!activeConnectionId || message.connectionId !== activeConnectionId) return;
    const entry = activeSubscriptions.get(message.subscriptionId);
    if (!entry) return;
    entry.controller.abort('Unsubscribed');
    try {
      entry.cleanup?.();
    } finally {
      activeSubscriptions.delete(message.subscriptionId);
    }
  };

  const handleSnapshot = async (message: SnapshotMessage): Promise<void> => {
    if (message.phase !== 'query') return;
    if (!activeConnectionId || message.connectionId !== activeConnectionId) {
      if (options.transport.getState() === 'connected') {
        await options.transport.send({
          type: 'snapshot',
          phase: 'result',
          connectionId: message.connectionId,
          requestId: message.requestId,
          timestamp: now(),
          error: serializeCapabilityError(
            createCapabilityError('forbidden', `Stale connection "${message.connectionId}" rejected.`),
          ),
        });
      }
      return;
    }
    await options.transport.send({
      type: 'snapshot',
      phase: 'result',
      connectionId: activeConnectionId,
      requestId: message.requestId,
      timestamp: now(),
      sessions: sessionManager.toSnapshotItems(message.sessionId),
    });
  };

  const onWireMessage = (message: CapabilityMessage): void => {
    switch (message.type) {
      case 'handshake':
        void handleHandshake(message);
        break;
      case 'discover':
        void handleDiscover(message);
        break;
      case 'request':
        void handleRequest(message);
        break;
      case 'cancel':
        void handleCancel(message);
        break;
      case 'subscribe':
        void handleSubscribe(message);
        break;
      case 'unsubscribe':
        void handleUnsubscribe(message);
        break;
      case 'snapshot':
        void handleSnapshot(message);
        break;
      default:
        break;
    }
  };

  return {
    async start() {
      if (!unsubMessage) {
        unsubMessage = options.transport.onMessage(onWireMessage);
      }
      if (!unsubState) {
        unsubState = options.transport.onStateChange((state) => {
          if (state === 'disconnected') {
            activeConnectionId = null;
            cleanupSubscriptions();
          }
        });
      }
      if (options.transport.getState() === 'disconnected') {
        await options.transport.connect();
      }
    },
    async stop(reason) {
      cleanupSubscriptions();
      activeConnectionId = null;
      unsubMessage?.();
      unsubMessage = null;
      unsubState?.();
      unsubState = null;
      if (options.transport.getState() !== 'disconnected') {
        await options.transport.disconnect(reason);
      }
    },
    emitEvent,
    getActiveConnectionId() {
      return activeConnectionId;
    },
    getSessionManager() {
      return sessionManager;
    },
  };
}
