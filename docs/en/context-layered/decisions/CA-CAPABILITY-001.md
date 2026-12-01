# CA-CAPABILITY-001: Private Incubation of Platform Capability Contracts and Host Runtime

**Status:** accepted (private incubation)  
**Owner:** Framework Architecture & Platform Integration  
**Related issue/spec:** CA-CAPABILITY-001 (Platform Capability Integration Plan)

## Context

Context-Action separates application intent and reactive state from UI frameworks. Extending it to consume device, browser, native host, or AI capabilities requires explicit contracts separating **Application Actions** from **Platform Capabilities**, a serialized wire boundary between client and host environments, host-owned session survival across WebView reloads, and an `ActionRegister` lifecycle bridge without altering existing core, store, or tool-protocol package responsibilities.

## Options considered

- **Add a subpath to `@context-action/core`**: Rejected because runtime schema validation, wire message envelopes, host gateways, and session managers do not belong in the zero-dependency action pipeline core.
- **Fold into `@context-action/tool-protocol`**: Rejected because `tool-protocol` intentionally owns LLM/MCP tool schemas without depending on `ActionRegister` or `StateStore`, whereas capability lifecycle bridging consumes both.
- **Create a private incubation package (`@context-action/capability`)**: Chosen so boundaries, contracts, and host adapters can be verified in an external lab repository before deciding public promotion.

## Decision

Introduce `@context-action/capability` (`packages/capability`, `private: true`, `0.0.0`) under `private-host-support` depending solely on `@context-action/core` and `@context-action/store-core`.

- Keep runtime sources strictly framework-neutral (`lib: ["ES2022"]`, zero DOM or React runtime imports).
- Enforce the async serialized wire boundary (`handshake`, `discover`, `request`, `response`, `cancel`, `event`, `subscribe`, `unsubscribe`, `snapshot`) between `CapabilityClient` and `CapabilityGateway`.
- Keep Host Gateway authoritative over connection IDs, origin validation, contract versions, input/result runtime schemas, OS permissions, and persistent `CapabilitySessionManager` lifecycles.
- Bridge `ActionRegister` (`Guard` -> `Result` -> `Observer`) via `bindCapabilityAction` so domain store commits occur only after capability settlement.

## Consequences and invariants

- Existing packages (`@context-action/core`, `@context-action/store-core`, `@context-action/tool-protocol`, `@context-action/react`) keep their existing responsibilities unchanged.
- Capability providers never mutate application business stores directly; actions commit domain state after validating capability outcomes.
- Host-owned sessions (`survivesClientReload: true`) remain independent of client/WebView lifecycles and are restored via `snapshot` and `createCapabilityStateProjection`.
- Promotion to a public package requires completing external host validation (Web Workbench + RN WebView Host) and an explicit surface promotion review.

## Verification evidence

- Package: [`packages/capability`](../../../../packages/capability/README.md)
- Unit tests: `packages/capability/test/*.test.ts`
- Focused gate: `pnpm --filter @context-action/capability build && pnpm --filter @context-action/capability type-check && pnpm --filter @context-action/capability test`

## Reversal or migration conditions

Archive or fold contracts into an existing package if external host experiments prove a separate capability layer is unnecessary; promote to `public` only after finalizing public APIs, React/RN ergonomics, and release cohort governance.
