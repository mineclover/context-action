import { useCallback } from 'react';
import type {
  CodePaneTab,
  HtmlStudioToolName,
  OAuthConnectionMode,
  PreviewViewportId,
  SiwcConfig,
  WebMCPConsoleTab,
} from '../business/oauth-html-studio-types';
import {
  useStudioBusinessAction,
  useStudioLayoutAction,
} from '../contexts/OpenAIOAuthHtmlStudioContexts';

export function useOpenAIOAuthHtmlStudioActions() {
  const dispatchBusiness = useStudioBusinessAction();
  const dispatchLayout = useStudioLayoutAction();

  const setConnectionMode = useCallback(
    (mode: OAuthConnectionMode) => {
      void dispatchBusiness('setConnectionMode', { mode });
    },
    [dispatchBusiness]
  );

  const setProxyBaseUrl = useCallback(
    (baseUrl: string) => {
      void dispatchBusiness('setProxyBaseUrl', { baseUrl });
    },
    [dispatchBusiness]
  );

  const setSelectedModel = useCallback(
    (model: string) => {
      void dispatchBusiness('setSelectedModel', { model });
    },
    [dispatchBusiness]
  );

  const probeOAuthProxy = useCallback(() => {
    void dispatchBusiness('probeOAuthProxy');
  }, [dispatchBusiness]);

  const updateSiwcConfig = useCallback(
    (patch: Partial<SiwcConfig>) => {
      void dispatchBusiness('updateSiwcConfig', patch);
    },
    [dispatchBusiness]
  );

  const startSiwcPkceLogin = useCallback(() => {
    void dispatchBusiness('startSiwcPkceLogin');
  }, [dispatchBusiness]);

  const completeSiwcCallback = useCallback(
    (code: string, state: string) => {
      void dispatchBusiness('completeSiwcCallback', { code, state });
    },
    [dispatchBusiness]
  );

  const setManualBearerToken = useCallback(
    (token: string, idToken?: string) => {
      void dispatchBusiness('setManualBearerToken', {
        token,
        ...(idToken === undefined ? {} : { idToken }),
      });
    },
    [dispatchBusiness]
  );

  const checkCentralAuthBffSession = useCallback(() => {
    void dispatchBusiness('checkCentralAuthBffSession');
  }, [dispatchBusiness]);

  const startCentralAuthBffLogin = useCallback(() => {
    void dispatchBusiness('startCentralAuthBffLogin');
  }, [dispatchBusiness]);

  const logoutCentralAuthBffSession = useCallback(() => {
    void dispatchBusiness('logoutCentralAuthBffSession');
  }, [dispatchBusiness]);

  const disconnectOAuth = useCallback(() => {
    void dispatchBusiness('disconnectOAuth');
  }, [dispatchBusiness]);

  const generateLiveHtml = useCallback(
    (prompt: string) => {
      void dispatchBusiness('generateLiveHtml', { prompt });
    },
    [dispatchBusiness]
  );

  const stopGeneration = useCallback(() => {
    void dispatchBusiness('stopGeneration');
  }, [dispatchBusiness]);

  const saveManualHtml = useCallback(
    (html: string, summary?: string) => {
      void dispatchBusiness('saveManualHtml', {
        html,
        ...(summary === undefined ? {} : { summary }),
      });
    },
    [dispatchBusiness]
  );

  const invokeWebMCPTool = useCallback(
    (
      toolName: HtmlStudioToolName,
      args: Record<string, unknown>,
      origin: 'host-console' | 'iframe-bridge' = 'host-console'
    ) => {
      void dispatchBusiness('invokeWebMCPTool', { toolName, args, origin });
    },
    [dispatchBusiness]
  );

  const toggleWebMCPScope = useCallback(
    (mounted: boolean) => {
      void dispatchBusiness('toggleWebMCPScope', { mounted });
    },
    [dispatchBusiness]
  );

  const resetStudio = useCallback(() => {
    void dispatchBusiness('resetStudio');
  }, [dispatchBusiness]);

  const setCodePaneTab = useCallback(
    (tab: CodePaneTab) => {
      void dispatchLayout('setCodePaneTab', { tab });
    },
    [dispatchLayout]
  );

  const setWebMCPConsoleTab = useCallback(
    (tab: WebMCPConsoleTab) => {
      void dispatchLayout('setWebMCPConsoleTab', { tab });
    },
    [dispatchLayout]
  );

  const setPreviewViewport = useCallback(
    (viewport: PreviewViewportId) => {
      void dispatchLayout('setPreviewViewport', { viewport });
    },
    [dispatchLayout]
  );

  const setManualHtmlDraft = useCallback(
    (draft: string | null) => {
      void dispatchLayout('setManualHtmlDraft', { draft });
    },
    [dispatchLayout]
  );

  const selectRevision = useCallback(
    (revision: number | null) => {
      void dispatchLayout('selectRevision', { revision });
    },
    [dispatchLayout]
  );

  const setShowAuthDrawer = useCallback(
    (open: boolean) => {
      void dispatchLayout('setShowAuthDrawer', { open });
    },
    [dispatchLayout]
  );

  return {
    setConnectionMode,
    setProxyBaseUrl,
    setSelectedModel,
    probeOAuthProxy,
    updateSiwcConfig,
    startSiwcPkceLogin,
    completeSiwcCallback,
    setManualBearerToken,
    checkCentralAuthBffSession,
    startCentralAuthBffLogin,
    logoutCentralAuthBffSession,
    disconnectOAuth,
    generateLiveHtml,
    stopGeneration,
    saveManualHtml,
    invokeWebMCPTool,
    toggleWebMCPScope,
    resetStudio,
    setCodePaneTab,
    setWebMCPConsoleTab,
    setPreviewViewport,
    setManualHtmlDraft,
    selectRevision,
    setShowAuthDrawer,
  };
}
