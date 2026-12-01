import { ActionRegister, type ActionPayloadMap, type ActionResultMap } from '@context-action/core';
import { createStateStore } from '@context-action/store-core';
import { describe, expect, it, vi } from 'vitest';
import {
  type CapabilityTraceEntry,
  bindCapabilityAction,
  createCapabilityClient,
  createCapabilityGateway,
  createCapabilityRegistry,
  createFaultInjectableTransport,
  createMemoryTransportPair,
  createRuntimeSchema,
  defineCapabilityContract,
} from '../src/index.js';

interface ProfileActions extends ActionPayloadMap {
  'profile.capturePhoto': { quality: 'high' | 'low'; allowed: boolean };
}

interface ProfileResults extends ActionResultMap<ProfileActions> {
  'profile.capturePhoto': { photoUri: string };
}

const cameraContract = defineCapabilityContract<{ quality: 'high' | 'low' }, { photoUri: string }>({
  id: 'camera.capture',
  version: '1.0.0',
  models: ['command'],
  input: createRuntimeSchema((v) =>
    typeof v === 'object' && v !== null && ((v as { quality?: unknown }).quality === 'high' || (v as { quality?: unknown }).quality === 'low')
      ? { ok: true, value: v as { quality: 'high' | 'low' } }
      : { ok: false, issues: ['invalid quality'] },
  ),
  result: createRuntimeSchema((v) =>
    typeof v === 'object' && v !== null && typeof (v as { photoUri?: unknown }).photoUri === 'string'
      ? { ok: true, value: v as { photoUri: string } }
      : { ok: false, issues: ['photoUri required'] },
  ),
  execution: {
    mode: 'async-command',
    completionSemantics: 'on-result',
    timeoutMs: 120,
    concurrency: 'serial',
    cancellable: true,
    idempotent: false,
  },
  access: {
    requiredPermissions: ['camera'],
    requiresUserConsent: true,
    allowUntrustedOrigin: false,
    sensitive: true,
  },
  lifecycle: {
    owner: 'action',
    survivesClientReload: false,
    supportsSnapshotRecovery: false,
  },
  recovery: {
    retryableOnTimeout: false,
    supportsStatusRequery: false,
    supportsReconnectRecovery: false,
  },
});

describe('ActionRegister <-> CapabilityClient lifecycle integration', () => {
  it('blocks capability invocation when Guard fails and commits store only after capability settles', async () => {
    const { clientTransport, hostTransport } = createMemoryTransportPair({ latencyMs: 15 });
    const executeSpy = vi.fn(async (input: { quality: 'high' | 'low' }) => ({
      photoUri: `mock://photo-${input.quality}.jpg`,
    }));

    const gateway = createCapabilityGateway({
      transport: hostTransport,
      registry: createCapabilityRegistry(),
      providers: [{ contract: cameraContract, execute: executeSpy }],
    });
    await gateway.start();

    const traces: CapabilityTraceEntry[] = [];
    const client = createCapabilityClient({
      transport: clientTransport,
      registry: createCapabilityRegistry([cameraContract]),
      onTrace: (entry) => traces.push(entry),
    });
    await client.connect();

    const register = new ActionRegister<ProfileActions, ProfileResults>();
    const domainStore = createStateStore('profile', { photoUri: null as string | null, lastError: null as string | null });

    bindCapabilityAction({
      register,
      action: 'profile.capturePhoto',
      client,
      capabilityId: 'camera.capture',
      guard: (payload) => payload.allowed || 'User disallowed capture in UI',
      mapInput: (payload) => ({ quality: payload.quality }),
      onCommit: ({ result }) => {
        domainStore.setValue({ photoUri: result.photoUri, lastError: null });
      },
      onError: (err) => {
        domainStore.update((prev) => ({ ...prev, lastError: `${err.code}: ${err.message}` }));
      },
      onTrace: (entry) => traces.push(entry),
    });

    // 1. Guard failure must NOT invoke host provider
    const aborted = await register.dispatchWithResult('profile.capturePhoto', { quality: 'high', allowed: false });
    expect(aborted.aborted).toBe(true);
    expect(executeSpy).not.toHaveBeenCalled();
    expect(domainStore.getValue().photoUri).toBeNull();

    // 2. While in-flight, store is NOT prematurely committed
    const inflightPromise = register.dispatchWithResult('profile.capturePhoto', { quality: 'high', allowed: true });
    expect(domainStore.getValue().photoUri).toBeNull();

    const completed = await inflightPromise;
    expect(completed.aborted).toBe(false);
    expect(completed.result).toEqual({ photoUri: 'mock://photo-high.jpg' });
    expect(domainStore.getValue().photoUri).toBe('mock://photo-high.jpg');
    expect(traces.some((t) => t.stage === 'guard_failed')).toBe(true);
    expect(traces.some((t) => t.stage === 'store_projected')).toBe(true);
    expect(traces.some((t) => t.stage === 'observed')).toBe(true);

    await gateway.stop();
  });

  it('handles timeout without committing and ignores late responses arriving after settlement', async () => {
    const { clientTransport, hostTransport } = createMemoryTransportPair();
    const faultTransport = createFaultInjectableTransport(clientTransport);

    const gateway = createCapabilityGateway({
      transport: hostTransport,
      registry: createCapabilityRegistry(),
      providers: [
        {
          contract: cameraContract,
          async execute() {
            await new Promise((resolve) => setTimeout(resolve, 90));
            return { photoUri: 'mock://late-photo.jpg' };
          },
        },
      ],
    });
    await gateway.start();

    const traces: CapabilityTraceEntry[] = [];
    const client = createCapabilityClient({
      transport: faultTransport,
      registry: createCapabilityRegistry([cameraContract]),
      onTrace: (entry) => traces.push(entry),
    });
    await client.connect();

    const register = new ActionRegister<ProfileActions, ProfileResults>();
    const domainStore = createStateStore('profile', { photoUri: null as string | null, lastError: null as string | null });

    bindCapabilityAction({
      register,
      action: 'profile.capturePhoto',
      client,
      capabilityId: 'camera.capture',
      timeoutMs: 30,
      mapInput: (payload) => ({ quality: payload.quality }),
      onCommit: ({ result }) => {
        domainStore.setValue({ photoUri: result.photoUri, lastError: null });
      },
      onError: (err) => {
        domainStore.update((prev) => ({ ...prev, lastError: err.code }));
      },
      onTrace: (entry) => traces.push(entry),
    });

    const outcome = await register.dispatchWithResult('profile.capturePhoto', { quality: 'low', allowed: true });
    expect(outcome.aborted).toBe(true);
    expect(domainStore.getValue()).toEqual({ photoUri: null, lastError: 'timeout' });

    // Wait past provider execution to confirm late response is ignored and never mutates store
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(domainStore.getValue().photoUri).toBeNull();
    expect(traces.some((t) => t.stage === 'late_response_ignored')).toBe(true);

    await gateway.stop();
  });
});
