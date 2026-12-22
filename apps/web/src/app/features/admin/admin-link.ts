import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { PnToast } from '@manni2805/pane/toast';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { SessionOverError } from '../../core/api/api-error';
import { errorMessage } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { Connectivity } from '../../core/network/connectivity';

/**
 * The way to the administration (S30) for somebody who has just got the role: the app may not know it
 * yet, and S30 would say “No access”. So the user is read again first; a toast says if that fails.
 */
@Injectable({ providedIn: 'root' })
export class AdminLink {
  private readonly session = inject(SessionService);
  private readonly online = inject(Connectivity).online;
  private readonly router = inject(Router);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);
  private readonly focus = inject(PageFocus);

  async open(): Promise<void> {
    if (!this.session.user()?.isInstanceAdmin) {
      if (!this.online()) {
        const text = this.transloco.translate<string>('offline.notAvailable.title');
        this.toast.show(text, { tone: 'warning' });
        return;
      }
      try {
        await this.session.refresh();
      } catch (error) {
        if (error instanceof SessionOverError) return;
        const { key, params } = errorMessage(error);
        this.toast.show(this.transloco.translate(key, params), { tone: 'danger' });
        return;
      }
    }
    await this.router.navigateByUrl('/admin');
    this.focus.keep();
  }
}
