/**
 * DIAGNOSTICS ARE FOR THE BETA SITE ONLY (Jordan, 22 Dec 2026). On every other host nothing asks for them and none are
 * sent, whatever an account's stored choice says (`diagnosticsDefault` is left as it is: beta reads the same one). The one
 * check behind the boxes, the words and the sends (stores/chainSearch.ts `sendSubmissionNow`), read each time it is asked.
 * No page at all is the command line, which sends them only when run with its own --diagnostics.
 */
import { isBetaHost } from '@/composables/usePrestigeBy';

export function diagnosticsAllowed(): boolean {
  if (typeof location === 'undefined') return true;
  try {
    return isBetaHost(location.hostname);
  } catch {
    return false;
  }
}
