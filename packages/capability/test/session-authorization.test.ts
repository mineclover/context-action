import { describe, expect, it, vi } from 'vitest';
import {
  createCapabilityClient,
  createCapabilityGateway,
  createCapabilityRegistry,
  createCapabilitySessionManager,
  createCapabilityStateProjection,
  createDefaultCapabilityAuthorizer,
  createFaultInjectableTransport,
  createMemoryTransportPair,
  createRuntimeSchema,
  defineCapabilityContract,
} from '../src/index.js';

const callStartContract = defineCapabilityContract<{ target: string }, { sessionId: string; status: string }>({
  id: 'call.start',
  version: '1.0.0',
  models: ['command', 'session'],
  input: createRuntimeSchema((v) =>
    typeof v === 'object' && v !== null && typeof (v as { target?: unknown }).target === 'string'
      ? { ok: true, value: v as { target: string } }
      : { ok: false, issues: ['target required'] },
  ),
  result: createRuntimeSchema((v) =>
    typeof v === 'object' && v !== null && typeof (v as { sessionId?: unknown }).sessionId === 'string'
      ? { ok: true, value: v as { sessionId: string; status: string } }
      : { ok: false, issues: ['sessionId required'] },
  ),
  execution: {
    mode: 'async-command',
    completionSemantics: 'on-session-created',
    timeoutMs: 500,
    concurrency: 'serial',
    cancellable: true,
    idempotent: false,
  },
  access: {
    requiredPermissions: ['microphone'],
    requiresUserConsent: false,
    allowUntrustedOrigin: false,
    sensitive: true,
  },
  lifecycle: {
    owner: 'host-session',
    survivesClientReload: true,
    supportsSnapshotRecovery: true,
  },
  recovery: {
    retryableOnTimeout: false,
    supportsStatusRequery: true,
    supportsReconnectRecovery: true,
  },
});

const appStateContract = defineCapabilityContract<Record<string, never>, { state: string }, { state: 'active' | 'background' }>({
  id: 'app.stateChanged',
  version: '1.0.0',
  models: ['event', 'stream'],
  input: createRuntimeSchema(() => ({ ok: true, value: {} })),
  result: createRuntimeSchema((v) => ({ ok: true, value: v as { state: string } })),
  event: createRuntimeSchema((v) =>
    typeof v === 'object' && v !== null && ((v as { state?: unknown }).state === 'active' || (v as { state?: unknown }).state === 'background')
      ? { ok: true, value: v as { state: 'active' | 'background' } }
      : { ok: false, issues: ['invalid app state'] },
  ),
  execution: {
    mode: 'subscription',
    completionSemantics: 'on-result',
    timeoutMs: 500,
    concurrency: 'parallel',
    cancellable: true,
    idempotent: true,
  },
  access: {
    requiredPermissions: [],
    requiresUserConsent: false,
    allowUntrustedOrigin: true,
    sensitive: false,
  },
  lifecycle: {
    owner: 'host-session',
    survivesClientReload: true,
    supportsSnapshotRecovery: true,
  },
  recovery: {
    retryableOnTimeout: true,
    supportsStatusRequery: true,
    supportsReconnectRecovery: true,
  },
});

describe('Authorization boundaries, Host Session survival, and Stream deduplication', () => {
  it('enforces origin, allowlist, OS permissions, and rejects stale connectionIds on Host Gateway', async () => {
    let micGranted = false;
    const { clientTransport, hostTransport } = createMemoryTransportPair();
    const faultTransport = createFaultInjectableTransport(clientTransport);

    const gateway = createCapabilityGateway({
      transport: hostTransport,
      registry: createCapabilityRegistry(),
      authorizer: createDefaultCapabilityAuthorizer({
        trustedOrigins: ['https://trusted.app'],
        hasPermission: (perm) => (perm === 'microphone' ? micGranted : true),
      }),
      providers: [
        {
          contract: callStartContract,
          async execute(input, ctx) {
            ctx.sessionManager.create({
              sessionId: 'call-001',
              capabilityId: 'call.start',
              state: { target: input.target },
            });
            return { sessionId: 'call-001', status: 'active' };
          },
        },
      ],
    });
    await gateway.start();

    const client = createCapabilityClient({
      transport: faultTransport,
      registry: createCapabilityRegistry([callStartContract]),
      clientOrigin: 'https://trusted.app',
    });
    await client.connect();

    // 1. OS permission denied
    await expect(client.invoke('call.start', { target: 'ai-agent' })).rejects.toMatchObject({
      code: 'permission_denied',
    });

    // 2. Untrusted origin rejected with forbidden
    micGranted = true;
    faultTransport.setFaults({ overrideClientOrigin: 'https://evil.example' });
    await expect(client.invoke('call.start', { target: 'ai-agent' })).rejects.toMatchObject({
      code: 'forbidden',
    });

    // 3. Stale connectionId rejected with forbidden
    faultTransport.resetFaults();
    faultTransport.setFaults({ overrideConnectionId: 'conn-stale-0' });
    await expect(client.invoke('call.start', { target: 'ai-agent' })).rejects.toMatchObject({
      code: 'forbidden',
    });

    // 4. Valid connection + trusted origin + granted permission succeeds
    faultTransport.resetFaults();
    const ok = await client.invoke('call.start', { target: 'ai-agent' });
    expect(ok.result).toEqual({ sessionId: 'call-001', status: 'active' });

    await gateway.stop();
  });

  it('keeps Host Session alive across client reload and restores StateProjection via snapshot', async () => {
    const { clientTransport, hostTransport } = createMemoryTransportPair();
    const sessionManager = createCapabilitySessionManager();

    const gateway = createCapabilityGateway({
      transport: hostTransport,
      registry: createCapabilityRegistry(),
      sessionManager,
      providers: [
        {
          contract: callStartContract,
          async execute(input, ctx) {
            ctx.sessionManager.create({
              sessionId: 'call-001',
              capabilityId: 'call.start',
              survivesClientReload: true,
              state: { target: input.target, active: true },
            });
            return { sessionId: 'call-001', status: 'active' };
          },
        },
      ],
    });
    await gateway.start();

    const client = createCapabilityClient({
      transport: clientTransport,
      registry: createCapabilityRegistry([callStartContract]),
    });
    const conn1 = await client.connect();
    await client.invoke('call.start', { target: 'ai-agent' });

    // Simulate WebView reload: client reconnects with a fresh connectionId
    const conn2 = await client.reconnect();
    expect(conn2).not.toBe(conn1);

    const snapshots = await client.getSnapshot('call-001');
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]?.sessionId).toBe('call-001');
    expect(snapshots[0]?.status).toBe('active');
    expect(snapshots[0]?.state).toEqual({ target: 'ai-agent', active: true });

    const projection = createCapabilityStateProjection('callProjection', {
      sessionId: null as string | null,
      active: false,
    });
    const restoredState = snapshots[0]?.state as { target: string; active: boolean };
    projection.reconcileSnapshot({ sessionId: snapshots[0]!.sessionId, active: restoredState.active }, snapshots[0]!.lastSequence);
    expect(projection.store.getValue().recoveredFromSnapshot).toBe(true);
    expect(projection.store.getValue().data).toEqual({ sessionId: 'call-001', active: true });

    await gateway.stop();
  });

  it('drops duplicate/out-of-order events and cleans up stream subscriptions on unsubscribe', async () => {
    const { clientTransport, hostTransport } = createMemoryTransportPair();
    const faultTransport = createFaultInjectableTransport(clientTransport);
    const cleanupSpy = vi.fn();

    const gateway = createCapabilityGateway({
      transport: hostTransport,
      registry: createCapabilityRegistry(),
      providers: [
        {
          contract: appStateContract,
          async execute() {
            return { state: 'active' };
          },
          subscribe() {
            return cleanupSpy;
          },
        },
      ],
    });
    await gateway.start();

    const client = createCapabilityClient({
      transport: faultTransport,
      registry: createCapabilityRegistry([appStateContract]),
    });
    await client.connect();

    const projection = createCapabilityStateProjection('appState', { state: 'active' as string });
    const received: Array<{ state: string; seq: number }> = [];
    const sub = await client.subscribe<Record<string, never>, { state: 'active' | 'background' }>(
      'app.stateChanged',
      {},
      (ev, meta) => {
        received.push({ state: ev.state, seq: meta.sequence });
        projection.applyEvent(meta.sequence, () => ({ state: ev.state }));
      },
    );

    // Duplicate event delivery (1 original + 2 duplicates = 3 on wire, only 1 applied)
    faultTransport.setFaults({ duplicateEventCount: 2 });
    await gateway.emitEvent('app.stateChanged', { state: 'background' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(received).toEqual([{ state: 'background', seq: 1 }]);
    expect(projection.store.getValue().lastSequence).toBe(1);

    // Reordered events: seq 3 arrives before seq 2 -> seq 2 is dropped by monotonic sequence guard
    faultTransport.resetFaults();
    faultTransport.setFaults({ reorderEvents: true });
    await gateway.emitEvent('app.stateChanged', { state: 'active' }); // seq 2 (held)
    await gateway.emitEvent('app.stateChanged', { state: 'background' }); // seq 3 (delivered first)
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(received).toEqual([
      { state: 'background', seq: 1 },
      { state: 'background', seq: 3 },
    ]);

    await sub.unsubscribe();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(cleanupSpy).toHaveBeenCalledTimes(1);

    await gateway.stop();
  });

  it('resolves subscription unsubscribe cleanly when transport disconnects concurrently', async () => {
    const { clientTransport, hostTransport } = createMemoryTransportPair();
    const cleanupSpy = vi.fn();

    const gateway = createCapabilityGateway({
      transport: hostTransport,
      registry: createCapabilityRegistry(),
      providers: [
        {
          contract: appStateContract,
          async execute() {
            return { state: 'active' };
          },
          subscribe() {
            return cleanupSpy;
          },
        },
      ],
    });
    await gateway.start();

    const client = createCapabilityClient({
      transport: clientTransport,
      registry: createCapabilityRegistry([appStateContract]),
    });
    await client.connect();

    const sub = await client.subscribe('app.stateChanged', {}, () => {});
    await gateway.stop();

    await expect(sub.unsubscribe()).resolves.toBeUndefined();
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
  });
});
