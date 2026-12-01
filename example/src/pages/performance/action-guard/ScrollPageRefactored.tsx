/**
 * @fileoverview ActionGuard Scroll & Virtualizer Demo Entry
 *
 * 6-layer Context-Layered entry composing ScrollActionProvider -> ScrollStoreProvider
 * -> ScrollRefProvider -> ScrollHandlerRegistry -> ScrollDemoView.
 */

import {
  ScrollActionProvider,
  ScrollRefProvider,
  ScrollStoreProvider,
} from './scroll/contexts/ScrollContexts';
import { ScrollHandlerRegistry } from './scroll/handlers/ScrollHandlerRegistry';
import { ScrollDemoView } from './scroll/views/ScrollDemoView';

export function ScrollPageRefactored() {
  return (
    <ScrollActionProvider>
      <ScrollStoreProvider>
        <ScrollRefProvider>
          <ScrollHandlerRegistry>
            <ScrollDemoView />
          </ScrollHandlerRegistry>
        </ScrollRefProvider>
      </ScrollStoreProvider>
    </ScrollActionProvider>
  );
}

export default ScrollPageRefactored;
