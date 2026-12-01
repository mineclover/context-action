import { createStateStore, type StateStore } from '@context-action/store-core';
import type { LifecyclePolicy } from './contracts.js';
import type { SnapshotItem } from './messages.js';

/**
 * Lifecycle state of a Host-owned capability session or long-lived resource.
 */
export type CapabilitySessionStatus = 'creating' | 'active' | 'ended' | 'failed';

/**
 * Host-owned session record surviving client/WebView reloads when permitted.
 */
export interface CapabilitySessionRecord<TState = unknown> {
  readonly sessionId: string;
  readonly capabilityId: string;
  readonly status: CapabilitySessionStatus;
  readonly owner: LifecyclePolicy['owner'];
  readonly survivesClientReload: boolean;
  readonly state: TState;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly lastSequence: number;
}

export interface CreateSessionInput<TState = unknown> {
  readonly sessionId: string;
  readonly capabilityId: string;
  readonly status?: CapabilitySessionStatus;
  readonly owner?: LifecyclePolicy['owner'];
  readonly survivesClientReload?: boolean;
  readonly state: TState;
}

/**
 * Host-side session manager owning external connection/call/recording/job resources
 * independently of WebView/client lifecycles.
 */
export interface CapabilitySessionManager {
  create<TState = unknown>(input: CreateSessionInput<TState>): CapabilitySessionRecord<TState>;
  get<TState = unknown>(sessionId: string): CapabilitySessionRecord<TState> | undefined;
  update<TState = unknown>(
    sessionId: string,
    patch: {
      readonly status?: CapabilitySessionStatus;
      readonly state?: TState;
      readonly lastSequence?: number;
    },
  ): CapabilitySessionRecord<TState> | undefined;
  end<TState = unknown>(
    sessionId: string,
    finalState?: TState,
  ): CapabilitySessionRecord<TState> | undefined;
  list(filter?: { readonly activeOnly?: boolean; readonly capabilityId?: string }): readonly CapabilitySessionRecord[];
  toSnapshotItems(sessionId?: string): readonly SnapshotItem[];
  clearVolatileSessions(): number;
}

/**
 * Creates a Host-owned CapabilitySessionManager.
 */
export function createCapabilitySessionManager(
  now: () => number = Date.now,
): CapabilitySessionManager {
  const sessions = new Map<string, CapabilitySessionRecord>();

  return {
    create<TState>(input: CreateSessionInput<TState>): CapabilitySessionRecord<TState> {
      const timestamp = now();
      const record: CapabilitySessionRecord<TState> = {
        sessionId: input.sessionId,
        capabilityId: input.capabilityId,
        status: input.status ?? 'active',
        owner: input.owner ?? 'host-session',
        survivesClientReload: input.survivesClientReload ?? true,
        state: input.state,
        createdAt: timestamp,
        updatedAt: timestamp,
        lastSequence: 0,
      };
      sessions.set(input.sessionId, record);
      return record;
    },
    get<TState>(sessionId: string): CapabilitySessionRecord<TState> | undefined {
      return sessions.get(sessionId) as CapabilitySessionRecord<TState> | undefined;
    },
    update<TState>(
      sessionId: string,
      patch: {
        readonly status?: CapabilitySessionStatus;
        readonly state?: TState;
        readonly lastSequence?: number;
      },
    ): CapabilitySessionRecord<TState> | undefined {
      const existing = sessions.get(sessionId) as CapabilitySessionRecord<TState> | undefined;
      if (!existing) return undefined;
      const updated: CapabilitySessionRecord<TState> = {
        ...existing,
        status: patch.status ?? existing.status,
        state: patch.state !== undefined ? patch.state : existing.state,
        lastSequence: patch.lastSequence ?? existing.lastSequence,
        updatedAt: now(),
      };
      sessions.set(sessionId, updated);
      return updated;
    },
    end<TState>(
      sessionId: string,
      finalState?: TState,
    ): CapabilitySessionRecord<TState> | undefined {
      const existing = sessions.get(sessionId) as CapabilitySessionRecord<TState> | undefined;
      if (!existing) return undefined;
      const ended: CapabilitySessionRecord<TState> = {
        ...existing,
        status: 'ended',
        state: finalState !== undefined ? finalState : existing.state,
        updatedAt: now(),
      };
      sessions.set(sessionId, ended);
      return ended;
    },
    list(filter) {
      const all = [...sessions.values()];
      return all.filter((session) => {
        if (filter?.activeOnly && session.status !== 'active' && session.status !== 'creating') {
          return false;
        }
        if (filter?.capabilityId && session.capabilityId !== filter.capabilityId) {
          return false;
        }
        return true;
      });
    },
    toSnapshotItems(sessionId) {
      const target = sessionId ? sessions.get(sessionId) : undefined;
      const records = sessionId ? (target ? [target] : []) : [...sessions.values()];
      return records.map((record) => ({
        sessionId: record.sessionId,
        capabilityId: record.capabilityId,
        status: record.status,
        owner: record.owner,
        survivesClientReload: record.survivesClientReload,
        state: record.state,
        lastSequence: record.lastSequence,
        updatedAt: record.updatedAt,
      }));
    },
    clearVolatileSessions() {
      let removed = 0;
      for (const [id, record] of sessions.entries()) {
        if (!record.survivesClientReload) {
          sessions.delete(id);
          removed += 1;
        }
      }
      return removed;
    },
  };
}

/**
 * Projection state synchronized in the application from Host events and snapshots.
 */
export interface CapabilityProjectionState<TState> {
  readonly connectionState: 'disconnected' | 'connecting' | 'connected';
  readonly lastSequence: number;
  readonly recoveredFromSnapshot: boolean;
  readonly updatedAt: number;
  readonly data: TState;
}

export interface CapabilityStateProjection<TState> {
  readonly store: StateStore<CapabilityProjectionState<TState>>;
  setConnectionState(connectionState: 'disconnected' | 'connecting' | 'connected'): void;
  applyEvent(sequence: number, updater: (prev: TState) => TState): boolean;
  reconcileSnapshot(data: TState, sequence: number): void;
  reset(initialData: TState): void;
}

/**
 * Creates a Store-backed projection for external Host capability/session state with
 * monotonic sequence deduplication and reload snapshot reconciliation.
 */
export function createCapabilityStateProjection<TState>(
  name: string,
  initialData: TState,
  now: () => number = Date.now,
): CapabilityStateProjection<TState> {
  const store = createStateStore<CapabilityProjectionState<TState>>(
    name,
    {
      connectionState: 'disconnected',
      lastSequence: 0,
      recoveredFromSnapshot: false,
      updatedAt: now(),
      data: initialData,
    },
    { now },
  );

  return {
    store,
    setConnectionState(connectionState) {
      store.update((prev) => ({
        ...prev,
        connectionState,
        updatedAt: now(),
      }));
    },
    applyEvent(sequence, updater) {
      const current = store.getValue();
      if (sequence <= current.lastSequence) {
        return false;
      }
      store.setValue({
        ...current,
        lastSequence: sequence,
        updatedAt: now(),
        data: updater(current.data),
      });
      return true;
    },
    reconcileSnapshot(data, sequence) {
      const current = store.getValue();
      store.setValue({
        ...current,
        lastSequence: Math.max(current.lastSequence, sequence),
        recoveredFromSnapshot: true,
        updatedAt: now(),
        data,
      });
    },
    reset(nextData) {
      store.setValue({
        connectionState: 'disconnected',
        lastSequence: 0,
        recoveredFromSnapshot: false,
        updatedAt: now(),
        data: nextData,
      });
    },
  };
}
