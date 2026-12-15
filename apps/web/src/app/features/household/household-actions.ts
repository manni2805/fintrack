import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import type { HouseholdDetail } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { PnSheet } from '@manni2805/pane/sheet';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { HouseholdFeedback } from './household-feedback';
import { HouseholdNameSheet } from './household-name-sheet';

/**
 * What the household switcher (shell sidebar) and S13 do with its events: switch the active
 * household (B17; blocked offline, because switching clears the cache) and open B18. After B18 the
 * new household is active, so S13 opens, where the user can invite people.
 */
@Injectable({ providedIn: 'root' })
export class HouseholdActions {
  private readonly households = inject(HouseholdsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly sheet = inject(PnSheet);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly online = inject(Connectivity).online;

  /** B17 opens: fresh member counts; until they arrive the rows show the role. */
  async loadList(): Promise<void> {
    try {
      await this.households.load();
    } catch {
      // The rows keep what the session knows.
    }
  }

  /** B17: makes the chosen household active; a failure says why in a toast. */
  async switchTo(id: string): Promise<void> {
    if (!this.online()) return this.feedback.offline();
    try {
      await this.households.switchTo(id);
    } catch (error) {
      await this.feedback.failed(error);
    }
  }

  /** B18, then S13 with the new household. */
  async create(): Promise<void> {
    const ref = this.sheet.open<HouseholdDetail>(
      HouseholdNameSheet,
      {},
      {
        title: this.transloco.translate('household.create'),
      },
    );
    if (await ref.closed) await this.router.navigateByUrl('/household');
  }
}
