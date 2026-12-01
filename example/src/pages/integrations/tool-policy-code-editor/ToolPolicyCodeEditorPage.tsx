import { ToolPolicyCodeEditorContextProvider } from './contexts/ToolPolicyCodeEditorContexts';
import { ToolPolicyCodeEditorHandlerRegistry } from './handlers/ToolPolicyCodeEditorHandlerRegistry';
import type { LiveCodingTurnRunner } from './runtime/toolPolicyEditorPipeline';
import { ToolPolicyCodeEditorView } from './views/ToolPolicyCodeEditorView';

export function ToolPolicyCodeEditorPage({
  liveCodingRunner,
}: {
  liveCodingRunner?: LiveCodingTurnRunner;
} = {}) {
  return (
    <ToolPolicyCodeEditorContextProvider>
      <ToolPolicyCodeEditorHandlerRegistry liveCodingRunner={liveCodingRunner}>
        <ToolPolicyCodeEditorView />
      </ToolPolicyCodeEditorHandlerRegistry>
    </ToolPolicyCodeEditorContextProvider>
  );
}

export default ToolPolicyCodeEditorPage;
