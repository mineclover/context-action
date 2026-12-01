import type {
  CapabilityAvailability,
  CapabilityContract,
  CapabilityDescriptor,
} from './contracts.js';
import { createCapabilityError } from './errors.js';
import type { CapabilityAbortSignal } from './runtime-env.js';
import type { CapabilitySessionManager } from './session.js';

/**
 * Execution context passed by the Host Gateway to a CapabilityProvider.
 */
export interface CapabilityExecutionContext<EventPayload = unknown> {
  readonly requestId: string;
  readonly connectionId: string;
  readonly actionId?: string;
  readonly sessionId?: string;
  readonly clientOrigin?: string;
  readonly signal: CapabilityAbortSignal;
  readonly sessionManager: CapabilitySessionManager;
  emitEvent(payload: EventPayload, sessionId?: string): Promise<void>;
}

/**
 * Subscription context passed to streaming/event CapabilityProviders.
 */
export interface CapabilitySubscriptionContext<EventPayload = unknown> {
  readonly subscriptionId: string;
  readonly connectionId: string;
  readonly signal: CapabilityAbortSignal;
  readonly sessionManager: CapabilitySessionManager;
  emitEvent(payload: EventPayload, sessionId?: string): Promise<void>;
}

/**
 * Platform Adapter / Provider implementing one CapabilityContract on the Host side.
 */
export interface CapabilityProvider<
  Input = unknown,
  Result = unknown,
  EventPayload = unknown,
  SnapshotPayload = unknown,
> {
  readonly contract: CapabilityContract<Input, Result, EventPayload, SnapshotPayload>;
  checkAvailability?(): Promise<CapabilityAvailability> | CapabilityAvailability;
  execute(
    input: Input,
    context: CapabilityExecutionContext<EventPayload>,
  ): Promise<Result>;
  cancel?(
    requestId: string,
    context: { readonly sessionId?: string; readonly reason?: string },
  ): Promise<void> | void;
  subscribe?(
    input: Input,
    context: CapabilitySubscriptionContext<EventPayload>,
  ): Promise<(() => void) | void> | (() => void) | void;
  getSnapshot?(sessionId: string): Promise<SnapshotPayload | undefined> | SnapshotPayload | undefined;
}

/**
 * Host-side authorization decision enforced prior to provider execution.
 */
export type CapabilityAuthDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly code: 'forbidden' | 'permission_denied';
      readonly reason: string;
    };

export interface CapabilityAuthRequest {
  readonly contract: CapabilityContract;
  readonly connectionId: string;
  readonly activeConnectionId: string | null;
  readonly clientOrigin?: string;
  readonly requestId?: string;
  readonly actionId?: string;
  readonly input: unknown;
}

/**
 * Security boundary evaluator verifying connection validity, origin trust, and OS permissions.
 */
export interface CapabilityAuthorizer {
  authorize(request: CapabilityAuthRequest): Promise<CapabilityAuthDecision> | CapabilityAuthDecision;
}

export interface DefaultCapabilityAuthorizerOptions {
  readonly trustedOrigins?: readonly string[];
  readonly allowlist?: ReadonlySet<string> | readonly string[];
  readonly deniedCapabilities?: ReadonlySet<string> | readonly string[];
  readonly hasPermission?: (permission: string, capabilityId: string) => Promise<boolean> | boolean;
}

function toSet(
  values: ReadonlySet<string> | readonly string[] | undefined,
): ReadonlySet<string> | undefined {
  if (!values) return undefined;
  return values instanceof Set ? values : new Set(values);
}

/**
 * Default Host-side authorizer enforcing active connection identity, origin trust,
 * capability allow/deny lists, and OS/Host permissions.
 */
export function createDefaultCapabilityAuthorizer(
  options: DefaultCapabilityAuthorizerOptions = {},
): CapabilityAuthorizer {
  const trustedOrigins = toSet(options.trustedOrigins);
  const allowlist = toSet(options.allowlist);
  const deniedCapabilities = toSet(options.deniedCapabilities);

  return {
    async authorize(request) {
      if (!request.activeConnectionId || request.connectionId !== request.activeConnectionId) {
        return {
          allowed: false,
          code: 'forbidden',
          reason: `Connection "${request.connectionId}" is not the active gateway session.`,
        };
      }

      if (!request.contract.access.allowUntrustedOrigin && trustedOrigins && trustedOrigins.size > 0) {
        if (!request.clientOrigin || !trustedOrigins.has(request.clientOrigin)) {
          return {
            allowed: false,
            code: 'forbidden',
            reason: `Untrusted origin "${request.clientOrigin ?? 'unknown'}" cannot access "${request.contract.id}".`,
          };
        }
      }

      if (deniedCapabilities?.has(request.contract.id)) {
        return {
          allowed: false,
          code: 'forbidden',
          reason: `Capability "${request.contract.id}" is blocked by host policy.`,
        };
      }

      if (allowlist && !allowlist.has(request.contract.id)) {
        return {
          allowed: false,
          code: 'forbidden',
          reason: `Capability "${request.contract.id}" is not allowlisted for this host.`,
        };
      }

      if (options.hasPermission) {
        for (const permission of request.contract.access.requiredPermissions) {
          const granted = await options.hasPermission(permission, request.contract.id);
          if (!granted) {
            return {
              allowed: false,
              code: 'permission_denied',
              reason: `OS/Host permission "${permission}" denied for "${request.contract.id}".`,
            };
          }
        }
      }

      return { allowed: true };
    },
  };
}

/**
 * Registry storing known CapabilityContracts by capability ID.
 */
export interface CapabilityRegistry {
  register<Input, Result, EventPayload, SnapshotPayload>(
    contract: CapabilityContract<Input, Result, EventPayload, SnapshotPayload>,
  ): void;
  get(id: string): CapabilityContract | undefined;
  has(id: string): boolean;
  list(): readonly CapabilityContract[];
  assertVersion(id: string, expectedVersion: string): CapabilityContract;
  toDescriptors(
    availabilityMap?: ReadonlyMap<string, CapabilityAvailability>,
  ): readonly CapabilityDescriptor[];
}

/**
 * Creates an in-memory CapabilityRegistry.
 */
export function createCapabilityRegistry(
  initialContracts: readonly CapabilityContract[] = [],
): CapabilityRegistry {
  const contracts = new Map<string, CapabilityContract>();

  const register = <Input, Result, EventPayload, SnapshotPayload>(
    contract: CapabilityContract<Input, Result, EventPayload, SnapshotPayload>,
  ): void => {
    contracts.set(contract.id, contract as CapabilityContract);
  };

  for (const contract of initialContracts) {
    register(contract);
  }

  return {
    register,
    get(id) {
      return contracts.get(id);
    },
    has(id) {
      return contracts.has(id);
    },
    list() {
      return [...contracts.values()];
    },
    assertVersion(id, expectedVersion) {
      const contract = contracts.get(id);
      if (!contract) {
        throw createCapabilityError('unsupported', `Capability "${id}" is not registered.`, {
          capabilityId: id,
          contractVersion: expectedVersion,
        });
      }
      if (contract.version !== expectedVersion) {
        throw createCapabilityError(
          'invalid_input',
          `Contract version mismatch for "${id}": expected "${contract.version}", received "${expectedVersion}".`,
          {
            capabilityId: id,
            contractVersion: expectedVersion,
            metadata: { registeredVersion: contract.version },
          },
        );
      }
      return contract;
    },
    toDescriptors(availabilityMap) {
      return [...contracts.values()].map((contract) => ({
        id: contract.id,
        version: contract.version,
        models: contract.models,
        summary: contract.summary,
        execution: contract.execution,
        access: contract.access,
        lifecycle: contract.lifecycle,
        recovery: contract.recovery,
        availability: availabilityMap?.get(contract.id) ?? { supported: true },
      }));
    },
  };
}
