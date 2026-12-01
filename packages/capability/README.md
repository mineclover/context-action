# @context-action/capability

> **Status:** Private Incubation (`private: true`, `0.0.0`)  
> **Architecture Decision:** [CA-CAPABILITY-001](../../docs/en/context-layered/decisions/CA-CAPABILITY-001.md)

Framework-neutral Platform Capability contracts, wire message protocol, Host Gateway / Client runtime, Host-owned Session Manager, State Projection over `@context-action/store-core`, and Action Lifecycle bridging over `@context-action/core`.

## Boundary Rules

- **Headless & Platform-Independent**: Compiles with `lib: ["ES2022"]` and zero DOM or React runtime dependencies (`@context-action/core` and `@context-action/store-core` only).
- **Contract-First**: Inputs, results, execution policies, access policies, and lifecycle ownership are validated both at compile time and across async wire boundaries.
- **Host Authority**: `CapabilityGateway` owns connection identity, origin checks, contract validation, authorization, OS permission checks, and persistent session lifecycles.
- **No Premature Domain Commit**: `bindCapabilityAction` bridges `ActionRegister` (`Guard` -> `Result` -> `Observer`) so domain stores update only after the capability contract settles.

## Verification

```bash
pnpm --filter @context-action/capability build
pnpm --filter @context-action/capability type-check
pnpm --filter @context-action/capability test
pnpm --filter @context-action/capability check
```
