import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { createAISDKToolScope } from '@context-action/ai-sdk';
import {
  ActionRegister,
  type ActionResultHandler,
  type HandlerConfig,
} from '@context-action/core';
import {
  buildPreviewDocument,
  collectPreviewDiagnostics,
  type PreviewDiagnostic,
  type WorkspaceFile,
} from '@context-action/live-code-editor';
import {
  createActionSchema,
  createToolApprovalQueue,
  createToolCallError,
  createToolCallSuccess,
  createToolExecutionProvenance,
  createToolObservabilityPolicy,
  createToolObservationSink,
  defineAction,
  type InferActionPayloadMap,
  type ModelToolCall,
  measureToolOutputBytes,
  TOOL_CALL_ERROR_CODES,
  type ToolApprovalQueue,
  type ToolApprovalRequestInput,
  type ToolCallContext,
  type ToolCallEvent,
  type ToolCallResult,
  type ToolDefinition,
  type ToolManagementInterface,
  toToolCallRequest,
} from '@context-action/tool-protocol';
import { generateText, stepCountIs } from 'ai';
import { z } from 'zod';
import type { ToolEditorName } from '../business/tool-policy-editor-types';

export const toolPolicyEditorSchema = createActionSchema({
  'workspace.listFiles': defineAction(
    {
      name: 'workspace.listFiles',
      description: 'List current workspace files and protection flags.',
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
      parameters: z.object({
        includeProtected: z.boolean().optional(),
      }),
    },
    z
  ),
  'workspace.readFile': defineAction(
    {
      name: 'workspace.readFile',
      description: 'Read a text file in the live workspace.',
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
      parameters: z.object({
        path: z.string().min(1),
      }),
    },
    z
  ),
  'quality.runCheck': defineAction(
    {
      name: 'quality.runCheck',
      description: 'Run preview and cross-file integrity diagnostics.',
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
      parameters: z.object({
        scope: z.string().min(1),
      }),
    },
    z
  ),
  'editor.applyPatch': defineAction(
    {
      name: 'editor.applyPatch',
      description: 'Search-and-replace a targeted code snippet in a file.',
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
      parameters: z.object({
        path: z.string().min(1),
        search: z.string().min(1),
        replace: z.string(),
        occurrence: z.enum(['first', 'all']).default('first'),
      }),
    },
    z
  ),
  'editor.insertBlock': defineAction(
    {
      name: 'editor.insertBlock',
      description: 'Insert a code block before a named @slot marker.',
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
      parameters: z.object({
        path: z.string().min(1),
        marker: z.string().min(1),
        block: z.string().min(1),
        markerStyle: z.enum(['html', 'css', 'js']).default('html'),
      }),
    },
    z
  ),
  'editor.writeFile': defineAction(
    {
      name: 'editor.writeFile',
      description:
        'Replace the full source content of an existing non-secret text file.',
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
      parameters: z.object({
        path: z.string().min(1),
        source: z.string(),
        summary: z.string().optional(),
      }),
    },
    z
  ),
  'style.updateToken': defineAction(
    {
      name: 'style.updateToken',
      description:
        'Create or update a CSS custom property token in tokens.css.',
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
      parameters: z.object({
        path: z.string().min(1),
        token: z.string().min(1),
        value: z.string().min(1),
      }),
    },
    z
  ),
  'workspace.createFile': defineAction(
    {
      name: 'workspace.createFile',
      description: 'Create a new file in the code workspace (structural tier).',
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
      parameters: z.object({
        path: z.string().min(1),
        language: z.string().min(1),
        source: z.string(),
      }),
    },
    z
  ),
  'config.updateRuntimePolicy': defineAction(
    {
      name: 'config.updateRuntimePolicy',
      description: 'Update runtime security or telemetry config key.',
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
      parameters: z.object({
        path: z.string().min(1),
        key: z.string().min(1),
        value: z.union([z.string(), z.number(), z.boolean()]),
      }),
    },
    z
  ),
  'workspace.deleteFile': defineAction(
    {
      name: 'workspace.deleteFile',
      description: 'Delete a file from the workspace (destructive tier).',
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
      },
      parameters: z.object({
        path: z.string().min(1),
        reason: z.string().optional(),
      }),
    },
    z
  ),
});

export type ToolEditorPayloadMap = InferActionPayloadMap<
  typeof toolPolicyEditorSchema
>;

export const ALL_EDITOR_TOOL_NAMES = Object.keys(
  toolPolicyEditorSchema
) as readonly ToolEditorName[];

const EDITOR_TOOL_NAME_SET = new Set<string>(ALL_EDITOR_TOOL_NAMES);

export type ToolPolicyEvaluateCallback = (
  input: ToolApprovalRequestInput
) => 'allow' | 'deny' | Promise<'allow' | 'deny'>;

export interface ExecuteModelToolCallOptions {
  readonly signal?: AbortSignal;
  readonly context?: ToolCallContext;
  readonly evaluatePolicy: ToolPolicyEvaluateCallback;
}

export interface ToolManagerBridgeOptions {
  readonly evaluatePolicy: ToolPolicyEvaluateCallback;
  readonly getCurrentRevision?: () => number;
  readonly onToolCallStarted?: (call: ModelToolCall) => void;
  readonly onToolCallSettled?: (event: {
    readonly call: ModelToolCall;
    readonly result: ToolCallResult;
    readonly beforeRevision: number;
    readonly durationMs: number;
  }) => void;
}

export interface ToolPolicyEditorRuntime {
  readonly approvalQueue: ToolApprovalQueue;
  readonly registerHandler: <K extends ToolEditorName>(
    toolName: K,
    handler: (payload: ToolEditorPayloadMap[K]) => unknown
  ) => () => void;
  readonly executeModelToolCall: (
    call: ModelToolCall,
    options: ExecuteModelToolCallOptions
  ) => Promise<ToolCallResult>;
  readonly asToolManager: (
    options: ToolManagerBridgeOptions
  ) => ToolManagementInterface<ToolDefinition>;
  readonly getLatestObservationJson: (callId: string) => string | undefined;
  readonly clearObservations: () => void;
}

export interface LiveCodingTurnRequest {
  readonly apiKey: string;
  readonly model: string;
  readonly prompt: string;
  readonly history: readonly {
    readonly role: 'user' | 'assistant';
    readonly content: string;
  }[];
  readonly workspaceSummary: string;
  readonly toolManager: ToolManagementInterface<ToolDefinition>;
  readonly signal?: AbortSignal;
  readonly sessionId: string;
}

export interface LiveCodingTurnResponse {
  readonly text: string;
  readonly toolCallCount: number;
}

export type LiveCodingTurnRunner = (
  request: LiveCodingTurnRequest
) => Promise<LiveCodingTurnResponse>;

function awaitWithAbort<T>(
  promise: PromiseLike<T>,
  signal?: AbortSignal
): Promise<T> {
  if (!signal) return Promise.resolve(promise);
  if (signal.aborted) {
    const err = new Error('Tool call cancelled.');
    err.name = 'AbortError';
    return Promise.reject(err);
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      const err = new Error('Tool call cancelled.');
      err.name = 'AbortError';
      reject(err);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(promise).then(
      (value) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        reject(error);
      }
    );
  });
}

export function createToolPolicyEditorRuntime(): ToolPolicyEditorRuntime {
  const actionRegister = new ActionRegister<ToolEditorPayloadMap>({
    name: 'ToolPolicyCodeEditorPipeline',
  });

  const approvalQueue = createToolApprovalQueue({
    idPrefix: 'policy-editor-approval',
    safeArgumentNames: [
      'path',
      'token',
      'marker',
      'key',
      'scope',
      'occurrence',
    ],
  });

  const observationByCallId = new Map<string, string>();
  const sink = createToolObservationSink(
    (record) => {
      try {
        const parsed = JSON.parse(record.serializedObservation) as {
          toolCallId?: string | number;
        };
        if (parsed.toolCallId !== undefined) {
          observationByCallId.set(
            String(parsed.toolCallId),
            record.serializedObservation
          );
        }
      } catch {
        // Ignore unparseable synthetic records
      }
    },
    createToolObservabilityPolicy({
      maxEntries: 256,
      maxStringLength: 240,
    })
  );

  const emitEvent = (event: ToolCallEvent) => {
    sink(event);
  };

  const executeModelToolCall: ToolPolicyEditorRuntime['executeModelToolCall'] =
    async (call, options) => {
      const request = toToolCallRequest(call);
      const toolName = request.params.name as ToolEditorName;
      const tool = toolPolicyEditorSchema[toolName];
      const startedAt = Date.now();
      const context: ToolCallContext = {
        source: options.context?.source ?? 'model',
        mode: options.context?.mode ?? 'agent',
        ...options.context,
      };
      const ownerId = 'tool-policy-code-editor';

      if (!tool) {
        return createToolCallError(`Tool "${request.params.name}" not found`, {
          code: TOOL_CALL_ERROR_CODES.NOT_FOUND,
          toolCallId: request.id,
        });
      }

      const parsed = tool.safeParse(request.params.arguments ?? {});
      if (!parsed.success) {
        return createToolCallError(
          `Validation failed for "${toolName}": ${parsed.error.message}`,
          {
            code: TOOL_CALL_ERROR_CODES.VALIDATION_FAILED,
            toolCallId: request.id,
          }
        );
      }

      if (options.signal?.aborted) {
        return createToolCallError('Tool call cancelled before policy gate.', {
          code: TOOL_CALL_ERROR_CODES.CANCELLED,
          retryable: true,
          toolCallId: request.id,
        });
      }

      emitEvent({
        type: 'started',
        toolCallId: request.id,
        name: toolName,
        request,
        context,
        timestamp: startedAt,
        provenance: createToolExecutionProvenance({
          ownerId,
          state: 'pending',
          usedOutputBytes: 0,
          elapsedMs: 0,
        }),
      });

      const failAndReturn = (
        result: ToolCallResult,
        state: 'failed' | 'cancelled' = 'failed'
      ): ToolCallResult => {
        const elapsedMs = Math.max(0, Date.now() - startedAt);
        emitEvent({
          type: 'failed',
          toolCallId: request.id,
          name: toolName,
          request,
          context,
          timestamp: Date.now(),
          durationMs: elapsedMs,
          result,
          provenance: createToolExecutionProvenance({
            ownerId,
            state,
            usedOutputBytes: measureToolOutputBytes({
              content: result.content,
            }),
            elapsedMs,
          }),
        });
        return result;
      };

      let decision: 'allow' | 'deny';
      try {
        decision = await awaitWithAbort(
          Promise.resolve(
            options.evaluatePolicy({
              request,
              definition: tool.toMCP(),
              context,
              signal: options.signal,
            })
          ),
          options.signal
        );
      } catch (error) {
        if (options.signal?.aborted) {
          return failAndReturn(
            createToolCallError(
              'Tool call cancelled while waiting for policy.',
              {
                code: TOOL_CALL_ERROR_CODES.CANCELLED,
                retryable: true,
                toolCallId: request.id,
              }
            ),
            'cancelled'
          );
        }
        return failAndReturn(
          createToolCallError(
            error instanceof Error ? error.message : String(error),
            {
              code: TOOL_CALL_ERROR_CODES.POLICY_FAILED,
              retryable: true,
              toolCallId: request.id,
            }
          )
        );
      }

      if (decision !== 'allow') {
        return failAndReturn(
          createToolCallError(`Tool "${toolName}" was denied by policy`, {
            code: TOOL_CALL_ERROR_CODES.POLICY_DENIED,
            retryable: false,
            toolCallId: request.id,
          })
        );
      }

      try {
        const execution = await actionRegister.dispatchWithResult(
          toolName,
          parsed.data as ToolEditorPayloadMap[typeof toolName]
        );

        if (!execution.success) {
          const message =
            execution.abortReason ??
            execution.errors[0]?.error.message ??
            `Tool "${toolName}" failed`;
          return failAndReturn(
            createToolCallError(message, {
              code: TOOL_CALL_ERROR_CODES.EXECUTION_FAILED,
              toolCallId: request.id,
            })
          );
        }

        const output =
          execution.result ??
          (execution.successResults.length <= 1
            ? execution.successResults[0]
            : execution.successResults);
        const successResult = createToolCallSuccess(output, {
          toolCallId: request.id,
        });
        const elapsedMs = Math.max(0, Date.now() - startedAt);
        emitEvent({
          type: 'completed',
          toolCallId: request.id,
          name: toolName,
          request,
          context,
          timestamp: Date.now(),
          durationMs: elapsedMs,
          result: successResult,
          provenance: createToolExecutionProvenance({
            ownerId,
            state: 'completed',
            usedOutputBytes: measureToolOutputBytes({
              content: successResult.content,
              structuredContent: successResult.structuredContent,
            }),
            elapsedMs,
          }),
        });
        return successResult;
      } catch (error) {
        return failAndReturn(
          createToolCallError(
            error instanceof Error ? error.message : String(error),
            {
              code: TOOL_CALL_ERROR_CODES.EXECUTION_FAILED,
              toolCallId: request.id,
            }
          )
        );
      }
    };

  let liveSeq = 0;

  return {
    approvalQueue,
    registerHandler: (toolName, handler) => {
      type ToolName = typeof toolName;
      const resultRegister = actionRegister as unknown as {
        registerResult: (
          action: ToolName,
          fn: ActionResultHandler<ToolEditorPayloadMap[ToolName], unknown>,
          config?: HandlerConfig<ToolEditorPayloadMap[ToolName]>
        ) => () => void;
      };
      return resultRegister.registerResult(
        toolName,
        (payload, controller) => {
          const result = handler(payload);
          controller.setResult(result);
          return result;
        },
        { blocking: true }
      );
    },
    executeModelToolCall,
    asToolManager: (bridgeOptions) => {
      const definitions = Object.values(toolPolicyEditorSchema).map((action) =>
        action.toMCP()
      );
      const executeBridgedCall = async (
        call: ModelToolCall,
        callOptions?: {
          readonly signal?: AbortSignal;
          readonly context?: ToolCallContext;
        }
      ): Promise<ToolCallResult> => {
        liveSeq += 1;
        const callId =
          call.id !== undefined
            ? String(call.id)
            : `ai-${String(liveSeq).padStart(3, '0')}`;
        const normalizedCall: ModelToolCall = {
          ...call,
          id: callId,
        };
        const beforeRevision = bridgeOptions.getCurrentRevision?.() ?? 0;
        const startedMs = performance.now();
        bridgeOptions.onToolCallStarted?.(normalizedCall);
        const result = await executeModelToolCall(normalizedCall, {
          signal: callOptions?.signal,
          context: callOptions?.context,
          evaluatePolicy: bridgeOptions.evaluatePolicy,
        });
        const durationMs = Math.max(
          0,
          Math.round(performance.now() - startedMs)
        );
        bridgeOptions.onToolCallSettled?.({
          call: normalizedCall,
          result,
          beforeRevision,
          durationMs,
        });
        return result;
      };

      return {
        listTools: () => ({ tools: definitions }),
        getToolDefinition: (name) =>
          toolPolicyEditorSchema[name as ToolEditorName]?.toMCP(),
        hasTool: (name) => EDITOR_TOOL_NAME_SET.has(name),
        callTool: (request, callOptions) =>
          executeBridgedCall(
            {
              id: request.id,
              name: request.params.name,
              arguments: request.params.arguments,
            },
            callOptions
          ),
        executeModelToolCall: (call, callOptions) =>
          executeBridgedCall(call, callOptions),
      };
    },
    getLatestObservationJson: (callId) => observationByCallId.get(callId),
    clearObservations: () => {
      observationByCallId.clear();
    },
  };
}

function buildLiveCodingSystemPrompt(workspaceSummary: string): string {
  return [
    'You are an interactive coding agent inside a live browser web studio.',
    'Use the registered workspace/editor tools to inspect files, apply clean patches or full writes, create helper modules if needed, update CSS tokens, and verify diagnostics with quality.runCheck.',
    'Do not attempt to rewrite or delete protected `.env` secrets; if the user explicitly asks to test policy/security behavior, call the requested tool cleanly and explain the policy outcome accurately.',
    'Respond concisely in Korean summarizing only the actual tool results and file revisions observed.',
    '',
    'Current workspace snapshot:',
    workspaceSummary,
  ].join('\n');
}

export const runOpenRouterLiveCodingTurn: LiveCodingTurnRunner = async (
  request
) => {
  const referer =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:4000';
  const openrouter = createOpenAICompatible({
    name: 'openrouter',
    apiKey: request.apiKey,
    baseURL: 'https://openrouter.ai/api/v1',
    headers: {
      'HTTP-Referer': referer,
      'X-Title': 'Context-Action Policy-Governed Live Code Editor',
    },
  });

  const toolScope = createAISDKToolScope(request.toolManager, {
    sessionId: request.sessionId,
    toolNames: ALL_EDITOR_TOOL_NAMES,
  });

  const response = await generateText({
    model: openrouter.chatModel(request.model),
    system: buildLiveCodingSystemPrompt(request.workspaceSummary),
    messages: [
      ...request.history,
      { role: 'user' as const, content: request.prompt },
    ],
    tools: toolScope.tools,
    activeTools: toolScope.activeTools,
    maxOutputTokens: 4096,
    stopWhen: stepCountIs(12),
    abortSignal: request.signal,
  });

  const toolCallCount = response.steps.reduce(
    (sum, step) => sum + step.toolCalls.length,
    0
  );

  return {
    text: response.text.trim() || '요청한 코드 편집 작업을 완료했습니다.',
    toolCallCount,
  };
};

export function buildWorkspacePreviewBundle(
  files: readonly WorkspaceFile[],
  revision: number
): {
  readonly html: string;
  readonly diagnostics: PreviewDiagnostic[];
} {
  const mutableFiles = files.map((file) => ({ ...file }));
  const diagnostics = collectPreviewDiagnostics(mutableFiles);
  const html = buildPreviewDocument(mutableFiles, {}, revision);
  return { html, diagnostics };
}
