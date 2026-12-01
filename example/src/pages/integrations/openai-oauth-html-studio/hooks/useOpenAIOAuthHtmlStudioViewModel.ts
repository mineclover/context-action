import { useStoreValue } from '@context-action/react';
import { useMemo } from 'react';
import {
  SIWC_OFFICIAL_ENDPOINTS,
  STUDIO_MODEL_OPTIONS,
  STUDIO_PROMPT_PRESETS,
  STUDIO_THEME_PRESETS,
} from '../business/oauth-html-studio-rules';
import type {
  CodePaneTab,
  OAuthConnectionMode,
  PreviewViewportId,
  StudioThemeId,
  WebMCPConsoleTab,
} from '../business/oauth-html-studio-types';
import { useStudioStore } from '../contexts/OpenAIOAuthHtmlStudioContexts';
import { buildWebMCPEnabledPreviewDoc } from '../runtime/openaiOAuthHtmlRuntime';

export const CONNECTION_MODE_OPTIONS: readonly {
  readonly id: OAuthConnectionMode;
  readonly label: string;
}[] = [
  { id: 'offline-demo', label: '오프라인 라이브 데모' },
  { id: 'openai-oauth-proxy', label: 'openai-oauth 프록시' },
  { id: 'siwc-pkce', label: 'Sign in with ChatGPT (SIWC)' },
];

export const CODE_PANE_TAB_OPTIONS: readonly {
  readonly id: CodePaneTab;
  readonly label: string;
}[] = [
  { id: 'live-source', label: '실시간 HTML' },
  { id: 'direct-edit', label: '직접 편집' },
  { id: 'stream-log', label: '스트림 로그' },
];

export const WEBMCP_CONSOLE_TAB_OPTIONS: readonly {
  readonly id: WebMCPConsoleTab;
  readonly label: string;
}[] = [
  { id: 'tools', label: '🌐 WebMCP 내장 도구' },
  { id: 'trace', label: '📡 실시간 호출 추적' },
  { id: 'oauth', label: '🔐 OAuth / PKCE 프로토콜' },
];

export const VIEWPORT_OPTIONS: readonly {
  readonly id: PreviewViewportId;
  readonly label: string;
}[] = [
  { id: 'desktop', label: 'Desktop' },
  { id: 'tablet', label: 'Tablet' },
  { id: 'mobile', label: 'Mobile' },
];

export function useOpenAIOAuthHtmlStudioViewModel() {
  const auth = useStoreValue(useStudioStore('auth'));
  const doc = useStoreValue(useStudioStore('document'));
  const webmcp = useStoreValue(useStudioStore('webmcp'));
  const ui = useStoreValue(useStudioStore('ui'));

  const selectedRevisionEntry = useMemo(() => {
    if (ui.selectedRevision === null) return null;
    return (
      doc.revisions.find((r) => r.revision === ui.selectedRevision) ?? null
    );
  }, [doc.revisions, ui.selectedRevision]);

  const displayedHtml = useMemo(() => {
    if (ui.manualDraft !== null) return ui.manualDraft;
    if (doc.streaming && doc.streamingPreviewHtml) {
      return doc.streamingPreviewHtml;
    }
    if (selectedRevisionEntry) return selectedRevisionEntry.source;
    return doc.html;
  }, [
    doc.html,
    doc.streaming,
    doc.streamingPreviewHtml,
    selectedRevisionEntry,
    ui.manualDraft,
  ]);

  const previewSrcDoc = useMemo(
    () => buildWebMCPEnabledPreviewDoc(displayedHtml, doc.revision),
    [displayedHtml, doc.revision]
  );

  const codeLines = useMemo(() => displayedHtml.split('\n'), [displayedHtml]);

  const isDraftDirty = Boolean(
    ui.manualDraft !== null && ui.manualDraft !== doc.html
  );

  const themeOptions = useMemo(
    () =>
      Object.values(STUDIO_THEME_PRESETS) as readonly {
        readonly id: StudioThemeId;
        readonly label: string;
      }[],
    []
  );

  return {
    auth,
    doc,
    webmcp,
    ui,
    displayedHtml,
    previewSrcDoc,
    codeLines,
    isDraftDirty,
    selectedRevisionEntry,
    connectionModeOptions: CONNECTION_MODE_OPTIONS,
    codePaneTabOptions: CODE_PANE_TAB_OPTIONS,
    webmcpConsoleTabOptions: WEBMCP_CONSOLE_TAB_OPTIONS,
    viewportOptions: VIEWPORT_OPTIONS,
    modelOptions:
      auth.discoveredModels.length > 0
        ? auth.discoveredModels
        : STUDIO_MODEL_OPTIONS,
    promptPresets: STUDIO_PROMPT_PRESETS,
    themeOptions,
    siwcEndpoints: SIWC_OFFICIAL_ENDPOINTS,
  };
}
