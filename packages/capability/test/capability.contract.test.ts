import { describe, expect, it } from 'vitest';
import {
  CAPABILITY_ERROR_CODES,
  type CapabilityProvider,
  createCapabilityClient,
  createCapabilityGateway,
  createCapabilityRegistry,
  createFaultInjectableTransport,
  createMemoryTransportPair,
  createRuntimeSchema,
  defineCapabilityContract,
  deserializeCapabilityError,
  isCapabilityError,
  serializeCapabilityError,
} from '../src/index.js';

const echoContract = defineCapabilityContract<{ text: string }, { echoed: string; length: number }>({
  id: 'device.echo',
  version: '1.0.0',
  models: ['command'],
  input: createRuntimeSchema((value) => {
    if (typeof value === 'object' && value !== null && typeof (value as { text?: unknown }).text === 'string') {
      return { ok: true, value: value as { text: string } };
    }
    return { ok: false, issues: ['input.text must be a string'] };
  }),
  result: createRuntimeSchema((value) => {
    if (
      typeof value === 'object'
      && value !== null
      && typeof (value as { echoed?: unknown }).echoed === 'string'
      && typeof (value as { length?: unknown }).length === 'number'
    ) {
      return { ok: true, value: value as { echoed: string; length: number } };
    }
    return { ok: false, issues: ['result must contain echoed string and length number'] };
  }),
  execution: {
    mode: 'async-command',
    completionSemantics: 'on-result',
    timeoutMs: 500,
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

describe('Capability contracts, wire messages, and fault transport', () => {
  it('invokes a valid capability across serialized async wire transport and supports discover', async () => {
    const { clientTransport, hostTransport } = createMemoryTransportPair();
    const clientRegistry = createCapabilityRegistry([echoContract]);
    const hostRegistry = createCapabilityRegistry();

    const echoProvider: CapabilityProvider<{ text: string }, { echoed: string; length: number }> = {
      contract: echoContract,
      async execute(input) {
        return { echoed: input.text, length: input.text.length };
      },
    };

    const gateway = createCapabilityGateway({
      transport: hostTransport,
      registry: hostRegistry,
      providers: [echoProvider],
    });
    await gateway.start();

    const client = createCapabilityClient({
      transport: clientTransport,
      registry: clientRegistry,
    });
    const connId = await client.connect();
    expect(connId).toBe('conn-1');

    const descriptors = await client.discover();
    expect(descriptors).toHaveLength(1);
    expect(descriptors[0]?.id).toBe('device.echo');

    const response = await client.invoke('device.echo', { text: 'hello' }, { actionId: 'demo.echo' });
    expect(response.result).toEqual({ echoed: 'hello', length: 5 });
    expect(response.actionId).toBe('demo.echo');
    expect(response.connectionId).toBe('conn-1');

    await gateway.stop();
  });

  it('rejects invalid input, unregistered capabilities, version mismatch, and corrupted response payloads', async () => {
    const { clientTransport, hostTransport } = createMemoryTransportPair();
    const faultTransport = createFaultInjectableTransport(clientTransport);
    const clientRegistry = createCapabilityRegistry([echoContract]);
    const hostRegistry = createCapabilityRegistry();

    const gateway = createCapabilityGateway({
      transport: hostTransport,
      registry: hostRegistry,
      providers: [
        {
          contract: echoContract,
          async execute(input) {
            return { echoed: input.text, length: input.text.length };
          },
        },
      ],
    });
    await gateway.start();

    const client = createCapabilityClient({
      transport: faultTransport,
      registry: clientRegistry,
    });
    await client.connect();

    await expect(client.invoke('device.echo', { text: 123 as unknown as string })).rejects.toMatchObject({
      code: 'invalid_input',
    });

    await expect(client.invoke('unknown.capability', {})).rejects.toMatchObject({
      code: 'unsupported',
    });

    // Version mismatch between client contract (2.0.0) and host contract (1.0.0)
    clientRegistry.register({ ...echoContract, version: '2.0.0' });
    await expect(client.invoke('device.echo', { text: 'v2' })).rejects.toMatchObject({
      code: 'invalid_input',
    });
    clientRegistry.register(echoContract);

    // Corrupted response payload detected by client schema validator
    faultTransport.setFaults({ corruptResponsePayload: true });
    await expect(client.invoke('device.echo', { text: 'corrupt' })).rejects.toMatchObject({
      code: 'execution_failed',
    });

    await gateway.stop();
  });

  it('round-trips all 9 canonical CapabilityError codes cleanly', () => {
    expect(CAPABILITY_ERROR_CODES).toHaveLength(9);
    for (const code of CAPABILITY_ERROR_CODES) {
      const err = deserializeCapabilityError(
        serializeCapabilityError(
          deserializeCapabilityError({
            name: 'CapabilityError',
            code,
            message: `Err ${code}`,
            details: { capabilityId: 'test.cap' },
          }),
        ),
      );
      expect(isCapabilityError(err)).toBe(true);
      expect(err.code).toBe(code);
      expect(err.details.capabilityId).toBe('test.cap');
    }
  });
});
