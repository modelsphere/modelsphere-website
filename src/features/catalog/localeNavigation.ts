import { readModelNavigationState } from './routes';

const storageKey = 'modelsphere.catalog.localeNavigation';

export function navigateToLocale(target: string, state: unknown) {
  if (state) {
    try {
      const href = new URL(target, window.location.href).href;
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({ href, state: readModelNavigationState(state) }),
      );
    } catch {
      // A blocked storage area must not prevent switching languages.
    }
  }
  // Each locale has its own router. A push followed by a reload leaves Back
  // trying to render the previous locale's URL in the new router.
  window.location.assign(target);
}

function restoreNavigation() {
  try {
    const saved = sessionStorage.getItem(storageKey);
    if (!saved) return;
    sessionStorage.removeItem(storageKey);
    const { href, state } = JSON.parse(saved);
    if (href !== window.location.href || history.state?.state) return;

    // BrowserRouter reads location.state from history.state.state on startup.
    history.replaceState(
      { ...history.state, state: readModelNavigationState(state) },
      '',
    );
  } catch {
    // Ignore unavailable storage or invalid data and open the shared URL.
  }
}

// Registered as a Docusaurus client module to run before the router mounts.
if (typeof window !== 'undefined') restoreNavigation();
