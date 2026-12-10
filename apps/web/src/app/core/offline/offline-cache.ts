import { Injectable } from '@angular/core';

/**
 * The offline cache of the signed-in user (ADR 0014). There is none yet: the PWA/offline slice
 * fills this in. Until then this is the single place that sign-out, a session that was discarded in
 * the re-login dialog and a change of user call, so the offline slice only has to implement
 * `clear()`. Language and appearance are not part of it (ADR 0003).
 */
@Injectable({ providedIn: 'root' })
export class OfflineCache {
  /** Deletes everything the app keeps for offline reading of the current user. */
  clear(): void {
    // TODO(offline slice): delete the user's cached API responses (ADR 0014).
  }
}
