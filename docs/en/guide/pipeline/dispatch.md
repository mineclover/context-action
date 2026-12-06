# Dispatch Methods

Different ways to trigger action pipelines with varying levels of control and result collection.

## Core Dispatch Methods

### Basic Dispatch

Simple action execution without result collection:

```typescript
interface UserActions extends ActionPayloadMap {
  updateProfile: { userId: string; data: UserProfile };
  sendNotification: { message: string; type: 'info' | 'success' | 'error' };
}

const userRegister = new ActionRegister<UserActions>();

// Basic dispatch - fire and continue
await userRegister.dispatch('updateProfile', {
  userId: '123',
  data: { name: 'John Doe', email: 'john@example.com' }
});

// Returns void (no result collection)
```

### Dispatch with Result Collection

Comprehensive execution with detailed results:

```typescript
const result = await userRegister.dispatchWithResult('updateProfile', 
  {
    userId: '123',
    data: { name: 'John Doe', email: 'john@example.com' }
  },
  { 
    result: { collect: true },  // Enable result collection
    timeout: 5000              // Optional timeout
  }
);

console.log(result);
// {
//   success: true,
//   aborted: false,
//   terminated: false,
//   results: [
//     { step: 'validation', success: true },
//     { step: 'update', userId: '123', updated: true },
//     { step: 'notification', sent: true }
//   ],
//   execution: {
//     handlersExecuted: 3,
//     startTime: 1640995200000,
//     endTime: 1640995200500,
//     duration: 500
//   }
// }
```

## React Integration Dispatch

### useActionDispatch Hook

Basic dispatching in React components:

```typescript
import { useActionDispatch } from './UserActionContext';

function UserComponent() {
  const dispatch = useActionDispatch();
  
  const handleUpdate = async () => {
    // Simple dispatch
    await dispatch('updateProfile', {
      userId: '123',
      data: { name: 'Updated Name' }
    });
  };
  
  return <button onClick={handleUpdate}>Update Profile</button>;
}
```

### useActionDispatchWithResult Hook

Result collection in React components:

```typescript
import { useActionDispatchWithResult } from './UserActionContext';

function AdvancedUserComponent() {
  const { dispatchWithResult } = useActionDispatchWithResult();
  
  const handleComplexUpdate = async () => {
    try {
      const result = await dispatchWithResult('updateProfile', 
        {
          userId: '123',
          data: { name: 'Complex Update' }
        },
        { result: { collect: true } }
      );
      
      if (result.success) {
        console.log('Update successful:', result.results);
      } else {
        console.error('Update failed:', result.errors);
      }
      
    } catch (error) {
      console.error('Operation failed:', error);
    }
  };
  
  return <button onClick={handleComplexUpdate}>Complex Update</button>;
}
```

## Dispatch Options

### Timeout Configuration

Prevent indefinite hanging with timeouts. Exceeding `timeout` aborts the dispatch signal and **rejects** the returned promise with `ActionTimeoutError` (detectable via `isActionTimeoutError(error)`), while internal work continues draining safely until settlement:

```typescript
import { isActionTimeoutError } from '@context-action/core';

try {
  const result = await actionRegister.dispatchWithResult(
    'longOperation',
    { data: 'large-dataset' },
    {
      result: { collect: true },
      timeout: 10000, // 10 second wall-clock timeout (includes queue wait & retries)
    },
  );
  console.log('Completed with outcome:', result.outcome, 'terminated early:', result.terminated);
} catch (error) {
  if (isActionTimeoutError(error)) {
    console.log(`Action "${error.action}" timed out after ${error.timeout}ms`);
  } else {
    throw error;
  }
}
```

> Note: `result.terminated === true` indicates that a handler explicitly ended the pipeline early via `controller.return(value)`, not a timeout.

### Result Collection Options

Control what results are collected:

```typescript
// Collect all results
const fullResult = await actionRegister.dispatchWithResult('operation', payload, {
  result: { collect: true }
});

// Errors are always available on result.errors and result.failedResults.
const successResult = await actionRegister.dispatchWithResult('operation', payload, {
  result: { collect: true }
});

// Collect results with metadata
const detailedResult = await actionRegister.dispatchWithResult('operation', payload, {
  result: { collect: true }
});
console.log(detailedResult.handlers); // Per-handler status, timing, and metadata
```

## Advanced Dispatch Patterns

### Conditional Dispatching

```typescript
function ConditionalDispatcher() {
  const dispatch = useActionDispatch();
  
  const handleUserAction = async (action: string, data: any) => {
    // Conditional dispatch based on user permissions
    const user = getCurrentUser();
    
    if (user.role === 'admin') {
      await dispatch('adminAction', { action, data, adminId: user.id });
    } else if (user.role === 'user') {
      await dispatch('userAction', { action, data, userId: user.id });
    } else {
      await dispatch('guestAction', { action, data });
    }
  };
  
  return <button onClick={() => handleUserAction('update', {})}>Action</button>;
}
```

### Batch Dispatching

```typescript
function BatchDispatcher() {
  const dispatch = useActionDispatch();
  
  const handleBatchOperation = async (items: any[]) => {
    // Sequential batch processing
    for (const item of items) {
      await dispatch('processItem', { item, batchId: generateId() });
    }
    
    // Final batch completion
    await dispatch('completeBatch', { 
      itemCount: items.length,
      completedAt: Date.now()
    });
  };
  
  // Parallel batch processing
  const handleParallelBatch = async (items: any[]) => {
    const batchId = generateId();
    
    // Dispatch all items in parallel
    const promises = items.map(item => 
      dispatch('processItem', { item, batchId })
    );
    
    await Promise.all(promises);
    
    // Completion after all parallel operations
    await dispatch('completeBatch', { 
      itemCount: items.length,
      batchId,
      mode: 'parallel'
    });
  };
  
  return (
    <div>
      <button onClick={() => handleBatchOperation(items)}>
        Sequential Batch
      </button>
      <button onClick={() => handleParallelBatch(items)}>
        Parallel Batch
      </button>
    </div>
  );
}
```

### Error Handling in Dispatch

```typescript
import { isActionTimeoutError, isActionValidationError } from '@context-action/core';

function ErrorHandlingDispatcher() {
  const { dispatchWithResult } = useActionDispatchWithResult();
  
  const handleRiskyOperation = async () => {
    try {
      const result = await dispatchWithResult('riskyOperation', 
        { data: 'sensitive-data' },
        { 
          result: { collect: true },
          timeout: 5000
        }
      );
      
      switch (result.outcome) {
        case 'cancelled':
          console.log('Operation was aborted:', result.abortReason);
          break;
        case 'debounced':
        case 'throttled':
          console.log('Skipped by timing guard:', result.outcome);
          break;
        case 'completed':
        case 'completed_with_errors':
          console.log('Operation completed:', result.result, result.successResults);
          break;
        case 'failed':
          console.log('Operation failed with fatal errors:', result.errors);
          break;
      }
      
    } catch (error) {
      if (isActionTimeoutError(error)) {
        console.error('Operation timed out:', error.timeout);
      } else if (isActionValidationError(error)) {
        console.error('Invalid payload:', error.issues);
      } else {
        console.error('Dispatch failed:', error);
      }
    }
  };
  
  return <button onClick={handleRiskyOperation}>Risky Operation</button>;
}
```

## Dispatch Result Structure

`dispatchWithResult()` resolves to `ExecutionResult<R>` (matching `packages/core/src/types.ts`). Caller timeouts (`ActionTimeoutError`), strict schema failures (`ActionValidationError`), and dispatches after shutdown (`ActionRegisterDestroyedError`) reject as errors rather than returning `ExecutionResult`.

```typescript
interface ExecutionResult<R = void> {
  success: boolean;
  aborted: boolean;
  abortReason: string | undefined;
  terminated: boolean; // True when ended early via controller.return()
  outcome: 'completed' | 'completed_with_errors' | 'failed' | 'cancelled' | 'debounced' | 'throttled';
  validation?: {
    passed: boolean;
    errors: string[];
  };
  result: R | R[] | undefined;   // Aggregated final result (by strategy)
  successResults: R[];           // Non-undefined handler results
  results: Array<R | undefined>; // Raw collected results
  failedResults: Array<{
    handlerId: string;
    error: Error;
    expectedType: string;
  }>;
  execution: {
    duration: number;
    admissionDuration: number;
    queueWaitDuration: number;
    pipelineDuration: number;
    retryDelayDuration?: number;
    resultProcessingDuration?: number;
    attempts?: Array<{
      startTime: number;
      endTime: number;
      duration: number;
      outcome: 'succeeded' | 'failed' | 'retried' | 'cancelled';
    }>;
    handlersExecuted: number;
    handlersSkipped: number;
    handlersFailed: number;
    startTime: number;
    endTime: number;
  };
  handlers: HandlerExecutionOutcome<R>[];
  raceDiagnostics?: {
    winnerId?: string;
    winner?: HandlerExecutionOutcome<R>;
    loserSnapshots: HandlerExecutionOutcome<R>[];
    pendingLosersAtReturn: number;
    observedLoserFailures: number;
  };
  errors: HandlerError[];
}
```

### Verified Dispatch & Outcome Handling Example

<!-- @context-action-compile -->
```typescript
import {
  ActionRegister,
  isActionTimeoutError,
  type ActionPayloadMap,
  type ActionResultMap,
  type ExecutionResult,
} from '@context-action/core';

interface ApiActions extends ActionPayloadMap {
  fetchUser: { userId: string };
  notify: { message: string };
}

interface ApiResults extends ActionResultMap<ApiActions> {
  fetchUser: { name: string };
}

const registry = new ActionRegister<ApiActions, ApiResults>({
  name: 'DispatchGuide',
  actions: {
    fetchUser: { queue: 'serial', timeout: 5000 },
    notify: { queue: 'immediate' },
  },
});

registry.registerResult('fetchUser', async payload => {
  await Promise.resolve();
  return { name: `User-${payload.userId}` };
});

registry.registerCommand('notify', payload => {
  console.info(payload.message);
});

async function runDispatchExamples() {
  // Fast-path eligible sequential dispatch
  await registry.dispatch('notify', { message: 'hello' });
  await registry.actions.notify({ message: 'via-proxy' });

  // Detailed execution result inspection
  try {
    const execution: ExecutionResult<{ name: string }> =
      await registry.dispatchWithResult(
        'fetchUser',
        { userId: '123' },
        { result: { collect: true, strategy: 'first' } },
      );

    switch (execution.outcome) {
      case 'completed':
      case 'completed_with_errors':
        console.info(execution.result, execution.terminated);
        break;
      case 'cancelled':
        console.warn('Aborted:', execution.abortReason);
        break;
      case 'debounced':
      case 'throttled':
        console.info('Skipped by timing guard:', execution.outcome);
        break;
      case 'failed':
        console.error('Failed:', execution.errors);
        break;
    }
  } catch (error) {
    if (isActionTimeoutError(error)) {
      console.error(`Action "${error.action}" timed out after ${error.timeout}ms`);
    }
  } finally {
    await registry.destroyAsync();
  }
}

void runDispatchExamples;
```

## Performance Optimization

### Efficient Dispatching & 2-Tier Fast Path

Reusing a long-lived `ActionRegister` instance preserves both the internal `CompiledActionPipeline` cache (skipping repeated handler sorting, role separation, and timing checks) and cached `actions` / `actionsWithResult` Proxy dispatchers.

In addition, default `dispatch()` calls without trace listeners, options, queueing, schema validation, guards, observers, timing guards, or `once` handlers automatically run on the zero-allocation sequential fast path while keeping identical abort and error semantics to `dispatchWithResult()`:

```typescript
// ✅ Good - reuse ActionRegister to preserve CompiledActionPipeline & Proxy caches
const register = new ActionRegister<MyActions>();

function OptimizedComponent() {
  const handleMultipleActions = async () => {
    await register.dispatch('action1', { data: 'a' });
    await register.actions.action2({ data: 'b' });
    await register.dispatch('action3', { data: 'c' });
  };
}

// ❌ Avoid - creating new registers repeatedly discards compiled pipeline caches
function InefficientComponent() {
  const handleAction = async () => {
    const newRegister = new ActionRegister<MyActions>(); // Expensive!
    await newRegister.dispatch('action', { data: 'test' });
  };
}
```

### Offline learning app case study

The PWA and Android hosts used the public `@context-action/core@2.0.0` API for storage queries and evaluation actions. Each runtime creates one typed `ActionRegister` and registers its handlers once. Use `registerResult` with `dispatchWithResult` when callers need a result, and use `registerCommand` with `dispatch` for lifecycle notifications whose callers need no result. [Product integration guide](https://github.com/mineclover/offline-learning-platform/blob/9d36102bd3fe01e87761c1f54cda21f7eb5a54f2/docs/CROSS_PLATFORM_RUNTIME.md#L35-L39)

**Share overlapping reads.** This example adapts the storage reader for one host scope. Concurrent callers share the same pending promise. Clearing it in `finally` allows the next call to read fresh data after success or failure. For keyed WebView reads, scope sharing to the same host session and include every argument that can change the result. Send each caller a response with its original request ID. [Storage reader](https://github.com/mineclover/offline-learning-platform/blob/9d36102bd3fe01e87761c1f54cda21f7eb5a54f2/packages/platform-runtime/src/index.ts#L25-L57) · [WebView bridge](https://github.com/mineclover/offline-learning-platform/blob/9d36102bd3fe01e87761c1f54cda21f7eb5a54f2/apps/mobile/src/observationBridge.ts#L224-L254)

<!-- @context-action-compile -->
```typescript
import { ActionRegister } from '@context-action/core';

type StorageSnapshot = { availableBytes: number };

export function createStorageReader(readHost: () => Promise<StorageSnapshot>) {
  const actions = new ActionRegister<
    { inspectStorage: undefined },
    { inspectStorage: StorageSnapshot }
  >();
  actions.registerResult('inspectStorage', readHost);

  async function inspect(): Promise<StorageSnapshot> {
    const result = await actions.dispatchWithResult('inspectStorage');
    if (result.outcome === 'completed' && result.successResults[0]) {
      return result.successResults[0];
    }
    throw new Error('Storage inspection failed');
  }

  let inFlight: Promise<StorageSnapshot> | undefined;

  return function inspectStorage() {
    inFlight ??= inspect().finally(() => {
      inFlight = undefined;
    });
    return inFlight;
  };
}
```

On the product's Android 17 x86_64 emulator, overlapping read sharing reduced actual Context-Action calls from 122 to 98 and SQLite reads from 124 to 100 on the direct WebView reply path. Renderer round-trip p95 fell from 30.0 to 22.0 ms across two runs and 122 requests per condition. The test pack ran in airplane mode and committed 24 checkpoint writes per condition. [Product benchmark and test setup](https://github.com/mineclover/offline-learning-platform/blob/9d36102bd3fe01e87761c1f54cda21f7eb5a54f2/docs/CROSS_PLATFORM_RUNTIME.md#L147-L173)

**Check the action outcome and the save result.** The evaluation actions have a single result-producing handler. After checking `outcome === 'completed'`, the caller reads the handler response from `successResults[0]` and checks its domain field `response.success`. A revision conflict or missing required evidence can arrive as a domain failure in a completed dispatch. Await the storage transaction before returning success. Update the UI from the committed result and emit the completion event only on the first successful completion. Identify retried writes with a stable write ID and check the expected revision in the storage transaction before accepting a concurrent write. [Evaluation actions](https://github.com/mineclover/offline-learning-platform/blob/9d36102bd3fe01e87761c1f54cda21f7eb5a54f2/apps/web/src/features/evaluation/evaluationRuntime.ts#L205-L267) · [Completion event](https://github.com/mineclover/offline-learning-platform/blob/9d36102bd3fe01e87761c1f54cda21f7eb5a54f2/apps/web/src/features/bridge/learningBridgeHost.ts#L250-L264)

**Keep high-frequency input local.** The handwriting pack handles pointer samples and Canvas rendering locally, using `requestAnimationFrame` to batch pending work. Completed strokes go to the pack's local IndexedDB. The host receives app-level actions for checkpoints, evaluation evidence, and completion. [Input and rendering path](https://github.com/mineclover/offline-learning-platform/blob/9d36102bd3fe01e87761c1f54cda21f7eb5a54f2/docs/HANDWRITING_PERFORMANCE.md#L5-L9) · [Local stroke and checkpoint storage](https://github.com/mineclover/offline-learning-platform/blob/9d36102bd3fe01e87761c1f54cda21f7eb5a54f2/apps/web/platform-static/contents/handwriting-practice/16/practice.js#L353-L389)

### Batch Result Collection

```typescript
function BatchResultCollector() {
  const { dispatchWithResult } = useActionDispatchWithResult();
  
  const handleBatchWithResults = async (operations: Operation[]) => {
    const results = await Promise.all(
      operations.map(op => 
        dispatchWithResult('processOperation', 
          { operation: op },
          { result: { collect: true } }
        )
      )
    );
    
    // Analyze batch results
    const successful = results.filter(r => r.success);
    const failed = results.filter(r => !r.success);
    
    console.log(`Batch complete: ${successful.length} success, ${failed.length} failed`);
    
    return {
      successful: successful.length,
      failed: failed.length,
      results: results
    };
  };
  
  return <button onClick={() => handleBatchWithResults(operations)}>
    Process Batch
  </button>;
}
```

## Dispatch Patterns by Use Case

### 1. Fire-and-Forget (Analytics)

```typescript
// No result needed, just trigger
await dispatch('trackEvent', { event: 'button_click', data: eventData });
```

### 2. Validation Pipeline (Result Collection)

```typescript
// Need to know if validation passed
const result = await dispatchWithResult('validateData', 
  { data: formData },
  { result: { collect: true } }
);

if (result.success) {
  proceedWithValidData();
} else {
  showValidationErrors(result.errors);
}
```

### 3. Multi-Step Operation (Progress Tracking)

```typescript
// Track progress through complex operation
const result = await dispatchWithResult('complexOperation', 
  { operation: 'data-migration' },
  { 
    result: { collect: true }
  }
);

// Show progress to user
result.results.forEach(step => {
  console.log(`Step ${step.step}: ${step.success ? '✅' : '❌'}`);
});
```

## Live Example: Result Collection with Dispatch

See comprehensive dispatch patterns in the [UseActionWithResult Demo](https://mineclover.github.io/context-action/example/react/useActionWithResult):

```typescript
// Sequential workflow execution with result collection
const executeWorkflow = async () => {
  const result = await dispatchWithResult('processWorkflow', 
    { data: workflowData },
    { result: { collect: true } }
  );
  
  // Handle different dispatch outcomes
  if (result.success) {
    setWorkflowResults(result.results);
  } else if (result.aborted) {
    setError(`Workflow aborted: ${result.abortReason}`);
  }
};
```

This example demonstrates real-world usage of `dispatchWithResult` with comprehensive error handling and UI integration.

## Related

- **[Priority System](./priority.md)** - Control execution order with priorities
- **[Blocking Operations](./dispatch.md)** - Control execution flow
- **[Abort Mechanisms](../patterns/action/advanced-patterns.md)** - Stop pipeline execution when needed
- **[Result Handling](./dispatch.md)** - Process and use dispatch results
