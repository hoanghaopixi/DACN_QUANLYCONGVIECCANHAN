import { flushSync } from 'react-dom';

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void> };
};

export type ViewTransitionMode = 'navigate' | 'theme';

export function runViewTransition(update: () => void, mode: ViewTransitionMode = 'navigate'): void {
  if (typeof document === 'undefined') {
    update();
    return;
  }

  const startViewTransition = (document as ViewTransitionDocument).startViewTransition;
  if (!startViewTransition) {
    update();
    return;
  }

  document.documentElement.setAttribute('data-vt-mode', mode);

  try {
    const transition = startViewTransition.call(document, () => flushSync(update));
    transition?.finished
      ?.catch(() => {})
      .finally(() => {
        if (document.documentElement.getAttribute('data-vt-mode') === mode) {
          document.documentElement.removeAttribute('data-vt-mode');
        }
      });
  } catch {
    document.documentElement.removeAttribute('data-vt-mode');
    update();
  }
}
