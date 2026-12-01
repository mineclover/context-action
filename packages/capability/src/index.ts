/**
 * Framework-neutral Platform Capability contracts, wire protocol, Host Gateway,
 * Client Runtime, Session Ownership, State Projection, and Action Lifecycle bridge.
 *
 * @packageDocumentation
 */

export type { BindCapabilityActionOptions } from './action-lifecycle.js';
export { bindCapabilityAction } from './action-lifecycle.js';
export type {
  CapabilityClient,
  CapabilityClientMetrics,
  CapabilityClientOptions,
  CapabilitySubscriptionHandle,
} from './client.js';
export { createCapabilityClient } from './client.js';
export type {
  AccessPolicy,
  CapabilityAvailability,
  CapabilityCompletionSemantics,
  CapabilityContract,
  CapabilityDescriptor,
  CapabilityExecutionModel,
  CapabilityInvokeOptions,
  CapabilityInvokeResult,
  CapabilityTraceEntry,
  CapabilityTraceStage,
  ExecutionPolicy,
  LifecyclePolicy,
  RecoveryPolicy,
  RuntimeSchema,
  RuntimeSchemaResult,
} from './contracts.js';
export {
  createRuntimeSchema,
  defineCapabilityContract,
} from './contracts.js';
export type {
  CapabilityErrorCode,
  CapabilityErrorDetails,
  SerializedCapabilityError,
} from './errors.js';
export {
  CAPABILITY_ERROR_CODES,
  CapabilityError,
  createCapabilityError,
  deserializeCapabilityError,
  isCapabilityError,
  serializeCapabilityError,
} from './errors.js';
export type {
  CapabilityGateway,
  CapabilityGatewayOptions,
} from './gateway.js';
export { createCapabilityGateway } from './gateway.js';
export type {
  BatchingTransport,
  BatchingTransportMetrics,
  BatchingTransportOptions,
  CancelMessage,
  CapabilityFaultPolicy,
  CapabilityMessage,
  CapabilityTransport,
  CapabilityTransportConnectionState,
  CapabilityWireEnvelope,
  CapabilityWireMessageKind,
  DiscoverMessage,
  EventBatchMessage,
  EventMessage,
  FaultInjectableTransport,
  HandshakeMessage,
  MemoryTransportPairOptions,
  RequestMessage,
  ResponseMessage,
  SnapshotItem,
  SnapshotMessage,
  SubscribeMessage,
  UnsubscribeMessage,
} from './messages.js';
export {
  createBatchingTransport,
  createFaultInjectableTransport,
  createMemoryTransportPair,
} from './messages.js';
export type {
  CapabilityAuthDecision,
  CapabilityAuthorizer,
  CapabilityAuthRequest,
  CapabilityExecutionContext,
  CapabilityProvider,
  CapabilityRegistry,
  CapabilitySubscriptionContext,
  DefaultCapabilityAuthorizerOptions,
} from './registry.js';
export {
  createCapabilityRegistry,
  createDefaultCapabilityAuthorizer,
} from './registry.js';
export type { CapabilityAbortSignal } from './runtime-env.js';
export type {
  CapabilityProjectionState,
  CapabilitySessionManager,
  CapabilitySessionRecord,
  CapabilitySessionStatus,
  CapabilityStateProjection,
  CreateSessionInput,
} from './session.js';
export {
  createCapabilitySessionManager,
  createCapabilityStateProjection,
} from './session.js';
