import { OpenAIOAuthHtmlStudioContextProvider } from './contexts/OpenAIOAuthHtmlStudioContexts';
import { OpenAIOAuthHtmlStudioHandlerRegistry } from './handlers/OpenAIOAuthHtmlStudioHandlerRegistry';
import type { HtmlStreamRunner } from './runtime/openaiOAuthHtmlRuntime';
import { OpenAIOAuthHtmlStudioView } from './views/OpenAIOAuthHtmlStudioView';

export function OpenAIOAuthHtmlStudioPage({
  htmlStreamRunner,
}: {
  htmlStreamRunner?: HtmlStreamRunner;
} = {}) {
  return (
    <OpenAIOAuthHtmlStudioContextProvider>
      <OpenAIOAuthHtmlStudioHandlerRegistry htmlStreamRunner={htmlStreamRunner}>
        <OpenAIOAuthHtmlStudioView />
      </OpenAIOAuthHtmlStudioHandlerRegistry>
    </OpenAIOAuthHtmlStudioContextProvider>
  );
}

export default OpenAIOAuthHtmlStudioPage;
