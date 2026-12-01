/**
 * Canonical Capability error codes aligned with Platform Capability failure boundaries.
 */
export const CAPABILITY_ERROR_CODES = [
  'unsupported',
  'invalid_input',
  'forbidden',
  'permission_denied',
  'cancelled',
  'timeout',
  'disconnected',
  'execution_failed',
  'outcome_unknown',
] as const;

/**
 * Discriminated capability failure code.
 */
export type CapabilityErrorCode = (typeof CAPABILITY_ERROR_CODES)[number];

/**
 * Structured metadata attached to a CapabilityError across process/bridge boundaries.
 */
export interface CapabilityErrorDetails {
  readonly capabilityId?: string;
  readonly requestId?: string;
  readonly actionId?: string;
  readonly sessionId?: string;
  readonly contractVersion?: string;
  readonly retryable?: boolean;
  readonly outcomeKnown?: boolean;
  readonly issues?: readonly string[];
  readonly metadata?: Readonly<Record<string, unknown>>;
}

/**
 * JSON-serializable wire representation of a CapabilityError.
 */
export interface SerializedCapabilityError {
  readonly name: 'CapabilityError';
  readonly code: CapabilityErrorCode;
  readonly message: string;
  readonly details?: CapabilityErrorDetails;
}

const CAPABILITY_ERROR_CODE_SET = new Set<string>(CAPABILITY_ERROR_CODES);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Typed error representing a contract, permission, transport, lifecycle, or execution failure.
 */
export class CapabilityError extends Error {
  readonly code: CapabilityErrorCode;
  readonly details: CapabilityErrorDetails;

  constructor(
    code: CapabilityErrorCode,
    message: string,
    details: CapabilityErrorDetails = {},
  ) {
    super(message);
    this.name = 'CapabilityError';
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, CapabilityError.prototype);
  }
}

/**
 * Factory for creating a CapabilityError with consistent defaults.
 */
export function createCapabilityError(
  code: CapabilityErrorCode,
  message: string,
  details: CapabilityErrorDetails = {},
): CapabilityError {
  return new CapabilityError(code, message, details);
}

/**
 * Type guard checking whether an unknown value is a CapabilityError.
 */
export function isCapabilityError(value: unknown): value is CapabilityError {
  if (value instanceof CapabilityError) return true;
  if (!isRecord(value)) return false;
  return (
    value.name === 'CapabilityError'
    && typeof value.code === 'string'
    && CAPABILITY_ERROR_CODE_SET.has(value.code)
    && typeof value.message === 'string'
  );
}

/**
 * Serializes a CapabilityError into a plain JSON-safe object for wire transport.
 */
export function serializeCapabilityError(error: unknown): SerializedCapabilityError {
  if (isCapabilityError(error)) {
    return {
      name: 'CapabilityError',
      code: error.code,
      message: error.message,
      details: error.details,
    };
  }
  const message = error instanceof Error ? error.message : String(error ?? 'Unknown capability error');
  return {
    name: 'CapabilityError',
    code: 'execution_failed',
    message,
  };
}

/**
 * Reconstructs a CapabilityError from a serialized wire error payload.
 */
export function deserializeCapabilityError(payload: unknown): CapabilityError {
  if (payload instanceof CapabilityError) {
    return payload;
  }
  if (isRecord(payload) && typeof payload.message === 'string') {
    const code = typeof payload.code === 'string' && CAPABILITY_ERROR_CODE_SET.has(payload.code)
      ? (payload.code as CapabilityErrorCode)
      : 'execution_failed';
    const details = isRecord(payload.details) ? (payload.details as CapabilityErrorDetails) : {};
    return new CapabilityError(code, payload.message, details);
  }
  return new CapabilityError('execution_failed', 'Unknown serialized capability error');
}
