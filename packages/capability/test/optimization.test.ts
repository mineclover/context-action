import { ActionRegister } from '@context-action/core';
import { describe, expect, it, vi } from 'vitest';
import {
  type CapabilityTraceEntry,
  bindCapabilityAction,
  createBatchingTransport,
  createCapabilityClient,
  createCapabilityGateway,
  createCapabilityRegistry,
  createMemoryTransportPair,
  createRuntimeSchema,
  defineCapabilityContract,
} from '../src/index.js';
import { createCapabilityAbortController } from '../src/runtime-env.js';

const idempotentQueryContract = defineCapabilityContract<{ key: string }, { value: string }>({
  id: 'device.query',
  version: '1.0.0',
  models: ['command'],
  input: createRuntimeSchema((v) =>
    typeof v === 'object' && v !== null && typeof (v as { key?: unknown }).key === 'string'
      ? { ok: true, value: v as { key: string } }
      : { ok: false, issues: ['key required'] },
  ),
  result: createRuntimeSchema((v) =>
    typeof v === 'object' && v !== null && typeof (v as { value?: unknown }).value === 'string'
      ? { ok: true, value: v as { value: string } }
      : { ok: false, issues: ['value required'] },
  ),
  execution: {
    mode: 'async-command',
    completionSemantics: 'on-result',
    timeoutMs: 1000,
    concurrency: 'parallel',
    cancellable: true,
    idempotent: true,
  },
  access: {
    requiredPermissions: [],
    requiresUserConsent: false,
    allowUntrustedOrigin: false,
    sensitive: false,
  },
  lifecycle: {
    owner: 'action',
    survivesClientReload: false,
    supportsSnapshotRecovery: false,
  },
  recovery: {
    retryableOnTimeout: true,
    supportsStatusRequery: false,
    supportsReconnectRecovery: false,
  },
});

const latestWinsSearchContract = defineCapabilityContract<{ query: string }, { query: string; hits: number }>({
  id: 'search.query',
  version: '1.0.0',
  models: ['command'],
  input: createRuntimeSchema((v) =>
    typeof v === 'object' && v !== null && typeof (v as { query?: unknown }).query === 'string'
      ? { ok: true, value: v as { query: string } }
      : { ok: false, issues: ['query required'] },
  ),
  result: createRuntimeSchema((v) =>
    typeof v === 'object' && v !== null && typeof (v as { query?: unknown }).query === 'string'
      ? { ok: true, value: v as { query: string; hits: number } }
      : { ok: false, issues: ['result invalid'] },
  ),
  execution: {
    mode: 'async-command',
    completionSemantics: 'on-result',
    timeoutMs: 1000,
    concurrency: 'latest-wins',
    cancellable: true,
    idempotent: true,
  },
  access: {
    requiredPermissions: [],
    requiresUserConsent: false,
    allowUntrustedOrigin: false,
    sensitive: false,
  },
  lifecycle: {
    owner: 'action',
    survivesClientReload: false,
    supportsSnapshotRecovery: false,
  },
  recovery: {
    retryableOnTimeout: true,
    supportsStatusRequery: false,
    supportsReconnectRecovery: false,
  },
});

const sensorStreamContract = defineCapabilityContract<Record<string, never>, { active: boolean }, { seq: number; value: number }>({
  id: 'sensor.stream',
  version: '1.0.0',
  models: ['stream', 'event'],
  input: createRuntimeSchema(() => ({ ok: true, value: {} })),
  result: createRuntimeSchema((v) => ({ ok: true, value: v as { active: boolean } })),
  event: createRuntimeSchema((v) =>
    typeof v === 'object' && v !== null && typeof (v as { seq?: unknown }).seq === 'number'
      ? { ok: true, value: v as { seq: number; value: number } }
      : { ok: false, issues: ['seq required'] },
  ),
  execution: {
    mode: 'subscription',
    completionSemantics: 'on-result',
    timeoutMs: 1000,
    concurrency: 'latest-wins',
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

describe('Capability transport & client optimizations (single-flight, latest-wins, event batching)', () => {
  it('coalesces concurrent idempotent invocations into a single wire request (single-flight)', async () => {
    const { clientTransport, hostTransport } = createMemoryTransportPair({ latencyMs: 15 });
    const executeSpy = vi.fn(async (input: { key: string }) => ({ value: `val:${input.key}` }));

    const gateway = createCapabilityGateway({
      transport: hostTransport,
      registry: createCapabilityRegistry(),
      providers: [{ contract: idempotentQueryContract, execute: executeSpy }],
    });
    await gateway.start();

    const traces: CapabilityTraceEntry[] = [];
    const client = createCapabilityClient({
      transport: clientTransport,
      registry: createCapabilityRegistry([idempotentQueryContract]),
      onTrace: (entry) => traces.push(entry),
    });
    await client.connect();

    const results = await Promise.all(
      Array.from({ length: 5 }, () => client.invoke('device.query', { key: 'os' })),
    );

    expect(executeSpy).toHaveBeenCalledTimes(1);
    for (const item of results) {
      expect(item.result).toEqual({ value: 'val:os' });
    }
    const metrics = client.getMetrics();
    expect(metrics.requestsInitiated).toBe(5);
    expect(metrics.wireRequestsSent).toBe(1);
    expect(metrics.singleFlightHits).toBe(4);
    expect(traces.some((t) => t.stage === 'request_coalesced')).toBe(true);

    await gateway.stop();
  });

  it('auto-cancels superseded requests for concurrency="latest-wins"', async () => {
    const { clientTransport, hostTransport } = createMemoryTransportPair();
    const executedQueries: string[] = [];
    let abortedCount = 0;

    const gateway = createCapabilityGateway({
      transport: hostTransport,
      registry: createCapabilityRegistry(),
      providers: [
        {
          contract: latestWinsSearchContract,
          async execute(input, ctx) {
            executedQueries.push(input.query);
            await new Promise<void>((resolve) => {
              const timer = setTimeout(resolve, 40);
              ctx.signal.addEventListener?.(
                'abort',
                () => {
                  abortedCount += 1;
                  clearTimeout(timer);
                  resolve();
                },
                { once: true },
              );
            });
            return { query: input.query, hits: input.query.length * 10 };
          },
        },
      ],
    });
    await gateway.start();

    const client = createCapabilityClient({
      transport: clientTransport,
      registry: createCapabilityRegistry([latestWinsSearchContract]),
    });
    await client.connect();

    // Case A: Synchronous burst cancels p1 & p2 before provider execution even begins
    const p1 = client.invoke('search.query', { query: 'a' }).catch((e: unknown) => e);
    const p2 = client.invoke('search.query', { query: 'ab' }).catch((e: unknown) => e);
    const p3 = client.invoke('search.query', { query: 'abc' });

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    expect(r1).toMatchObject({ code: 'cancelled' });
    expect(r2).toMatchObject({ code: 'cancelled' });
    expect(r3.result).toEqual({ query: 'abc', hits: 30 });
    expect(executedQueries).toEqual(['abc']);
    expect(client.getMetrics().latestWinsCancelled).toBe(2);

    // Case B: In-flight request superseded after provider started -> provider AbortSignal fires
    const p4 = client.invoke('search.query', { query: 'slow' }).catch((e: unknown) => e);
    await new Promise((resolve) => setTimeout(resolve, 10));
    const p5 = client.invoke('search.query', { query: 'fast' });

    const [r4, r5] = await Promise.all([p4, p5]);
    expect(r4).toMatchObject({ code: 'cancelled' });
    expect(r5.result).toEqual({ query: 'fast', hits: 40 });
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(abortedCount).toBe(1);

    await gateway.stop();
  });

  it('coalesces and batches high-frequency host events over createBatchingTransport', async () => {
    const { clientTransport, hostTransport } = createMemoryTransportPair();
    const batchingHostTransport = createBatchingTransport(hostTransport, {
      eventBatchWindowMs: 16,
      coalesceByCapability: true,
      maxBatchSize: 64,
    });

    const gateway = createCapabilityGateway({
      transport: batchingHostTransport,
      registry: createCapabilityRegistry(),
      providers: [
        {
          contract: sensorStreamContract,
          async execute() {
            return { active: true };
          },
          subscribe() {
            return () => {};
          },
        },
      ],
    });
    await gateway.start();

    const traces: CapabilityTraceEntry[] = [];
    const client = createCapabilityClient({
      transport: clientTransport,
      registry: createCapabilityRegistry([sensorStreamContract]),
      onTrace: (entry) => traces.push(entry),
    });
    await client.connect();

    const received: Array<{ seq: number; value: number }> = [];
    await client.subscribe<Record<string, never>, { seq: number; value: number }>(
      'sensor.stream',
      {},
      (ev) => {
        received.push(ev);
      },
    );

    batchingHostTransport.resetMetrics();

    for (let i = 1; i <= 100; i += 1) {
      await gateway.emitEvent('sensor.stream', { seq: i, value: i * 2 });
    }
    await batchingHostTransport.flush();
    await new Promise((resolve) => setTimeout(resolve, 30));

    const hostMetrics = batchingHostTransport.getMetrics();
    const clientMetrics = client.getMetrics();

    expect(hostMetrics.eventsEnqueued).toBe(100);
    expect(hostMetrics.eventsCoalesced).toBe(99);
    expect(hostMetrics.wireSends).toBe(1);
    expect(received).toEqual([{ seq: 100, value: 200 }]);
    expect(clientMetrics.eventBatchesReceived).toBe(1);
    expect(traces.some((t) => t.stage === 'event_batch_received')).toBe(true);

    // Now test coalesceByCapability: false (all events delivered in 2 batches for 100 events @ maxBatchSize=64)
    batchingHostTransport.setOptions({ coalesceByCapability: false });
    batchingHostTransport.resetMetrics();
    received.length = 0;

    for (let i = 101; i <= 200; i += 1) {
      await gateway.emitEvent('sensor.stream', { seq: i, value: i });
    }
    await batchingHostTransport.flush();
    await new Promise((resolve) => setTimeout(resolve, 30));

    const uncoalescedMetrics = batchingHostTransport.getMetrics();
    expect(uncoalescedMetrics.eventsEnqueued).toBe(100);
    expect(uncoalescedMetrics.eventsCoalesced).toBe(0);
    expect(uncoalescedMetrics.wireSends).toBe(2);
    expect(received).toHaveLength(100);
    expect(received[99]).toEqual({ seq: 200, value: 200 });

    await gateway.stop();
  });

  it('supports single-flight deduplication with per-caller AbortSignal and ActionRegister bridge', async () => {
    const { clientTransport, hostTransport } = createMemoryTransportPair({ latencyMs: 25 });
    const executeSpy = vi.fn(async (input: { key: string }) => ({ value: `val:${input.key}` }));

    const gateway = createCapabilityGateway({
      transport: hostTransport,
      registry: createCapabilityRegistry(),
      providers: [{ contract: idempotentQueryContract, execute: executeSpy }],
    });
    await gateway.start();

    const client = createCapabilityClient({
      transport: clientTransport,
      registry: createCapabilityRegistry([idempotentQueryContract]),
    });
    await client.connect();

    // 1) Partial abort: aborting caller 1 leaves callers 2 & 3 resolving from the single wire request
    const ac1 = createCapabilityAbortController();
    const ac2 = createCapabilityAbortController();
    const ac3 = createCapabilityAbortController();

    const p1 = client
      .invoke('device.query', { key: 'sig' }, { signal: ac1.signal })
      .catch((err: unknown) => err);
    const p2 = client.invoke('device.query', { key: 'sig' }, { signal: ac2.signal });
    const p3 = client.invoke('device.query', { key: 'sig' }, { signal: ac3.signal });

    ac1.abort('caller-1-abort');

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    expect(executeSpy).toHaveBeenCalledTimes(1);
    expect(r1).toMatchObject({ code: 'cancelled' });
    expect(r2.result).toEqual({ value: 'val:sig' });
    expect(r3.result).toEqual({ value: 'val:sig' });
    expect(client.getMetrics().wireRequestsSent).toBe(1);
    expect(client.getMetrics().singleFlightHits).toBe(2);

    // 2) Full abort: if all callers abort, underlying request cancels and next call sends fresh wire request
    const acA = createCapabilityAbortController();
    const acB = createCapabilityAbortController();
    const pA = client
      .invoke('device.query', { key: 'all-abort' }, { signal: acA.signal })
      .catch((err: unknown) => err);
    const pB = client
      .invoke('device.query', { key: 'all-abort' }, { signal: acB.signal })
      .catch((err: unknown) => err);

    acA.abort();
    acB.abort();

    const [rA, rB] = await Promise.all([pA, pB]);
    expect(rA).toMatchObject({ code: 'cancelled' });
    expect(rB).toMatchObject({ code: 'cancelled' });

    const rFresh = await client.invoke('device.query', { key: 'all-abort' });
    expect(rFresh.result).toEqual({ value: 'val:all-abort' });
    expect(client.getMetrics().wireRequestsSent).toBe(3);

    // 3) ActionRegister + bindCapabilityAction (passes controller.signal automatically)
    client.resetMetrics();
    executeSpy.mockClear();

    const register = new ActionRegister<
      { 'device.read': { key: string } },
      { 'device.read': { value: string } }
    >({
      name: 'SingleFlightActionTest',
    });
    const unregister = bindCapabilityAction({
      register,
      action: 'device.read',
      client,
      capabilityId: 'device.query',
      mapInput: (payload) => payload,
    });

    const actionResults = await Promise.all(
      Array.from({ length: 4 }, () =>
        register.dispatchWithResult('device.read', { key: 'via-action' }),
      ),
    );

    expect(executeSpy).toHaveBeenCalledTimes(1);
    expect(client.getMetrics().requestsInitiated).toBe(4);
    expect(client.getMetrics().wireRequestsSent).toBe(1);
    expect(client.getMetrics().singleFlightHits).toBe(3);
    for (const res of actionResults) {
      expect(res.success).toBe(true);
    }

    unregister();
    await gateway.stop();
  });
});
