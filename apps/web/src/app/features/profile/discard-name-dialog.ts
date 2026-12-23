import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { type PnDialogAction, PnDialogComponent } from '@manni2805/pane/dialog';
import { LanguageService } from '../../i18n/language.service';

/**
 * S15 asks before a name that is not saved is lost. A `pn-dialog` of the page and not
 * `PnDialog.confirm()`, which nobody but the user can close: this one goes with the page when the
 * session ends, and `answer()` takes it back when the name is saved after all.
 */
@Component({
  selector: 'ft-discard-name-dialog',
  imports: [PnDialogComponent, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-dialog
      *transloco="let t; prefix: 'profile.discard'"
      [open]="open()"
      [title]="t('title')"
      [actions]="actions()"
      (closed)="answer(false)"
      >{{ t('text') }}</pn-dialog
    >
  `,
})
export class DiscardNameDialog {
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly openState = signal(false);
  private asking: Promise<boolean> | null = null;
  private resolve: (discard: boolean) => void = () => undefined;

  readonly open = this.openState.asReadonly();

  protected readonly actions = computed<PnDialogAction[]>(() => {
    this.language.lang();
    const t = (key: string) => this.transloco.translate<string>(`profile.discard.${key}`);
    return [
      // The safe one first (Pane Dialog).
      { label: t('keep'), kind: 'default', onClick: () => this.answer(false) },
      { label: t('discard'), kind: 'destructive', onClick: () => this.answer(true) },
    ];
  });

  /** `true`: the name may go. A second request while the dialog is open gets its answer. */
  ask(): Promise<boolean> {
    this.asking ??= new Promise<boolean>((resolve) => (this.resolve = resolve));
    this.openState.set(true);
    return this.asking;
  }

  answer(discard: boolean): void {
    this.openState.set(false);
    this.asking = null;
    this.resolve(discard);
  }
}
