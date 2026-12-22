import { effect, inject, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { HOME_URL } from '../../core/auth/session.service';
import { ExemptionService } from '../../core/exemption/exemption.service';
import { HouseholdsService } from '../../core/households/households.service';
import { HouseholdFeedback } from '../household/household-feedback';

/**
 * Leaves a page of the tax exemption when the active household switches the area off while the page is
 * open: its tab is gone then too. Call it in the constructor of the page. A page that is opened
 * without the area shows “Not found”, and another household is no reason to leave.
 */
export function leaveWhenHidden(): void {
  const households = inject(HouseholdsService);
  const { available } = inject(ExemptionService);
  const feedback = inject(HouseholdFeedback);
  const focus = inject(PageFocus);
  const router = inject(Router);
  let shownIn: string | null = null;
  effect(() => {
    const active = households.activeId();
    const hidden = !available() && active !== null && active === shownIn;
    shownIn = available() ? active : null;
    if (!hidden) return;
    untracked(() => {
      feedback.notice('exemption.shared.hidden');
      void router.navigateByUrl(HOME_URL).then(() => focus.keep());
    });
  });
}
