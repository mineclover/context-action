import type {
  ActionNames,
  ActionPayloadMap,
  ActionRegister,
  ActionResult,
  ActionResultMap,
  UnregisterFunction,
} from '@context-action/core';
import type { CapabilityClient } from './client.js';
import type {
  CapabilityInvokeResult,
  CapabilityTraceEntry,
} from './contracts.js';
import {
  type CapabilityError,
  createCapabilityError,
  isCapabilityError,
} from './errors.js';

export interface BindCapabilityActionOptions<
  TActions extends ActionPayloadMap,
  TResults extends ActionResultMap<TActions>,
  K extends ActionNames<TActions> & keyof TResults,
  TCapInput = unknown,
  TCapResult = ActionResult<TResults, K>,
> {
  readonly register: ActionRegister<TActions, TResults>;
  readonly action: K;
  readonly client: CapabilityClient;
  readonly capabilityId: string;
  readonly guard?: (payload: TActions[K]) => boolean | string | Promise<boolean | string>;
  readonly mapInput: (payload: TActions[K]) => TCapInput;
  readonly mapResult?: (
    invokeResult: CapabilityInvokeResult<TCapResult>,
    payload: TActions[K],
  ) => ActionResult<TResults, K>;
  readonly onCommit?: (
    invokeResult: CapabilityInvokeResult<TCapResult>,
    payload: TActions[K],
  ) => void | Promise<void>;
  readonly onError?: (error: CapabilityError, payload: TActions[K]) => void | Promise<void>;
  readonly timeoutMs?: number;
  readonly onTrace?: (entry: CapabilityTraceEntry) => void;
  readonly now?: () => number;
}

/**
 * Bridges an ActionRegister action (`Guard` -> `Result` -> `Observer`) to a CapabilityClient
 * invocation, ensuring domain state commits occur only after the capability settles.
 */
export function bindCapabilityAction<
  TActions extends ActionPayloadMap,
  TResults extends ActionResultMap<TActions>,
  K extends ActionNames<TActions> & keyof TResults,
  TCapInput = unknown,
  TCapResult = ActionResult<TResults, K>,
>(
  options: BindCapabilityActionOptions<TActions, TResults, K, TCapInput, TCapResult>,
): UnregisterFunction {
  const now = options.now ?? Date.now;
  const actionKey = String(options.action);
  const idBase = `capability.${actionKey}.${options.capabilityId}`;

  const emitTrace = (entry: Omit<CapabilityTraceEntry, 'timestamp'>): void => {
    options.onTrace?.({
      ...entry,
      timestamp: now(),
    });
  };

  const unregGuard = options.register.registerGuard(
    options.action,
    async (payload, controller) => {
      emitTrace({
        stage: 'dispatch',
        actionId: actionKey,
        capabilityId: options.capabilityId,
        connectionId: options.client.getConnectionId() ?? undefined,
      });
      if (!options.guard) {
        emitTrace({
          stage: 'guard_passed',
          actionId: actionKey,
          capabilityId: options.capabilityId,
        });
        return;
      }
      const verdict = await options.guard(payload);
      if (verdict === true) {
        emitTrace({
          stage: 'guard_passed',
          actionId: actionKey,
          capabilityId: options.capabilityId,
        });
        return;
      }
      const reason = typeof verdict === 'string'
        ? verdict
        : `Guard blocked action "${actionKey}".`;
      emitTrace({
        stage: 'guard_failed',
        actionId: actionKey,
        capabilityId: options.capabilityId,
        detail: reason,
      });
      controller.abort(reason);
    },
    { id: `${idBase}.guard`, priority: 100 },
  );

  const unregResult = options.register.registerResult(
    options.action,
    async (payload, controller) => {
      try {
        const input = options.mapInput(payload);
        const invokeResult = await options.client.invoke<TCapInput, TCapResult>(
          options.capabilityId,
          input,
          {
            signal: controller.signal,
            timeoutMs: options.timeoutMs,
            actionId: actionKey,
          },
        );

        await options.onCommit?.(invokeResult, payload);
        emitTrace({
          stage: 'store_projected',
          actionId: actionKey,
          capabilityId: options.capabilityId,
          requestId: invokeResult.requestId,
          sessionId: invokeResult.sessionId,
          connectionId: invokeResult.connectionId,
        });

        if (options.mapResult) {
          return options.mapResult(invokeResult, payload);
        }
        return invokeResult.result as unknown as ActionResult<TResults, K>;
      } catch (error) {
        const capError = isCapabilityError(error)
          ? error
          : createCapabilityError(
              'execution_failed',
              error instanceof Error ? error.message : String(error),
              { capabilityId: options.capabilityId, actionId: actionKey },
            );
        await options.onError?.(capError, payload);
        controller.abort(capError.message);
        return undefined as unknown as ActionResult<TResults, K>;
      }
    },
    { id: `${idBase}.result`, priority: 10, blocking: true },
  );

  const unregObserver = options.register.registerObserver(
    options.action,
    (event) => {
      emitTrace({
        stage: 'observed',
        actionId: actionKey,
        capabilityId: options.capabilityId,
        detail: `outcome=${event.outcome}`,
      });
    },
    { id: `${idBase}.observer`, when: 'always' },
  );

  return () => {
    unregObserver();
    unregResult();
    unregGuard();
  };
}
