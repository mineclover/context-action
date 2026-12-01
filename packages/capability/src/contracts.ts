import type { CapabilityAbortSignal } from './runtime-env.js';

/**
 * Six canonical execution and resource lifecycle models for Platform Capabilities.
 */
export type CapabilityExecutionModel =
  | 'command'
  | 'event'
  | 'stream'
  | 'job'
  | 'surface'
  | 'session';

/**
 * Validation outcome returned by a RuntimeSchema.
 */
export type RuntimeSchemaResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly string[] };

/**
 * Framework-neutral runtime schema contract validating data across process boundaries.
 */
export interface RuntimeSchema<T> {
  readonly description?: string;
  validate(value: unknown): RuntimeSchemaResult<T>;
}

/**
 * Creates a RuntimeSchema wrapper from a validator function.
 */
export function createRuntimeSchema<T>(
  validate: (value: unknown) => RuntimeSchemaResult<T>,
  description?: string,
): RuntimeSchema<T> {
  return { description, validate };
}

/**
 * Completion semantics for capability invocations.
 */
export type CapabilityCompletionSemantics =
  | 'on-result'
  | 'on-session-created'
  | 'on-job-accepted';

/**
 * Execution policy defining timing, concurrency, cancellation, and completion semantics.
 */
export interface ExecutionPolicy {
  readonly mode: 'sync-bridge' | 'async-command' | 'subscription';
  readonly completionSemantics: CapabilityCompletionSemantics;
  readonly timeoutMs: number;
  readonly concurrency: 'parallel' | 'serial' | 'latest-wins';
  readonly cancellable: boolean;
  readonly idempotent: boolean;
}

/**
 * Access and security boundary policy verified by the Host Gateway.
 */
export interface AccessPolicy {
  readonly requiredPermissions: readonly string[];
  readonly requiresUserConsent: boolean;
  readonly allowUntrustedOrigin: boolean;
  readonly sensitive: boolean;
}

/**
 * Resource ownership and survival policy across client/WebView reloads.
 */
export interface LifecyclePolicy {
  readonly owner: 'action' | 'host-session' | 'host-job' | 'host-surface';
  readonly survivesClientReload: boolean;
  readonly supportsSnapshotRecovery: boolean;
}

/**
 * Failure recovery policy for timeout, disconnect, and unknown outcomes.
 */
export interface RecoveryPolicy {
  readonly retryableOnTimeout: boolean;
  readonly supportsStatusRequery: boolean;
  readonly supportsReconnectRecovery: boolean;
}

/**
 * Availability check result reported by a provider or environment.
 */
export interface CapabilityAvailability {
  readonly supported: boolean;
  readonly reason?: string;
}

/**
 * Full public Capability Contract separating platform capabilities from Application Actions.
 */
export interface CapabilityContract<
  Input = unknown,
  Result = unknown,
  EventPayload = unknown,
  SnapshotPayload = unknown,
> {
  readonly id: string;
  readonly version: string;
  readonly models: readonly CapabilityExecutionModel[];
  readonly summary?: string;
  readonly input: RuntimeSchema<Input>;
  readonly result: RuntimeSchema<Result>;
  readonly event?: RuntimeSchema<EventPayload>;
  readonly snapshot?: RuntimeSchema<SnapshotPayload>;
  readonly execution: ExecutionPolicy;
  readonly access: AccessPolicy;
  readonly lifecycle: LifecyclePolicy;
  readonly recovery: RecoveryPolicy;
}

/**
 * Identity helper preserving exact generic inference when defining capability contracts.
 */
export function defineCapabilityContract<
  Input,
  Result,
  EventPayload = unknown,
  SnapshotPayload = unknown,
>(
  contract: CapabilityContract<Input, Result, EventPayload, SnapshotPayload>,
): CapabilityContract<Input, Result, EventPayload, SnapshotPayload> {
  return contract;
}

/**
 * Public capability metadata advertised during `discover`.
 */
export interface CapabilityDescriptor {
  readonly id: string;
  readonly version: string;
  readonly models: readonly CapabilityExecutionModel[];
  readonly summary?: string;
  readonly execution: ExecutionPolicy;
  readonly access: AccessPolicy;
  readonly lifecycle: LifecyclePolicy;
  readonly recovery: RecoveryPolicy;
  readonly availability: CapabilityAvailability;
}

/**
 * Options passed to CapabilityClient.invoke.
 */
export interface CapabilityInvokeOptions {
  readonly signal?: CapabilityAbortSignal;
  readonly timeoutMs?: number;
  readonly actionId?: string;
  readonly sessionId?: string;
}

/**
 * Structured result envelope returned by CapabilityClient.invoke.
 */
export interface CapabilityInvokeResult<Result = unknown> {
  readonly capabilityId: string;
  readonly contractVersion: string;
  readonly requestId: string;
  readonly connectionId: string;
  readonly actionId?: string;
  readonly sessionId?: string;
  readonly result: Result;
}

/**
 * Ordered lifecycle and bridge trace stages observed across Client, Gateway, and Store.
 */
export type CapabilityTraceStage =
  | 'dispatch'
  | 'guard_passed'
  | 'guard_failed'
  | 'handshake'
  | 'discover'
  | 'request_sent'
  | 'request_coalesced'
  | 'gateway_received'
  | 'gateway_authorized'
  | 'gateway_rejected'
  | 'provider_started'
  | 'provider_completed'
  | 'response_received'
  | 'cancel_sent'
  | 'late_response_ignored'
  | 'event_received'
  | 'event_batch_received'
  | 'event_dropped'
  | 'snapshot_requested'
  | 'snapshot_restored'
  | 'store_projected'
  | 'observed'
  | 'error';

/**
 * Trace record emitted for observability and Workbench inspection.
 */
export interface CapabilityTraceEntry {
  readonly stage: CapabilityTraceStage;
  readonly timestamp: number;
  readonly capabilityId?: string;
  readonly actionId?: string;
  readonly requestId?: string;
  readonly sessionId?: string;
  readonly connectionId?: string;
  readonly sequence?: number;
  readonly detail?: string;
  readonly errorCode?: string;
}
