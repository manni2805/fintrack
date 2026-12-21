import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ErrorCode, PERSON_NAME_MAX_LENGTH, type PersonInfo } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PN_SHEET_DATA, PnSheetOffline, PnSheetRef } from '@manni2805/pane/sheet';
import { PnTextField } from '@manni2805/pane/text-field';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { hasErrorCode } from '../../core/api/api-error';
import { type Message, fieldMessages, nameError } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { clientId } from '../../core/client-id';
import { CLOCK } from '../../core/clock';
import { ExemptionService } from '../../core/exemption/exemption.service';
import { Connectivity } from '../../core/network/connectivity';
import { isGone, sheetError } from '../household/household-feedback';

/** The household the person is added to: the user's private one. */
export interface PersonSheetData {
  householdId: string;
}

let nextId = 0;

/**
 * B32 · Add person: somebody without an account whose tax exemption the user keeps.
 *
 * The id is made here when the sheet opens, so sending the form again after a lost answer does not
 * create a second person (ADR 0017); after the server has refused the time in it, the next try takes a
 * new one. Closes with the person as the API returned it, or with `gone` (404).
 */
@Component({
  selector: 'ft-person-sheet',
  imports: [PnBanner, PnButton, PnSheetOffline, PnTextField, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ft-form" novalidate (submit)="save($event)" *transloco="let t">
      @let problem = error();
      <pn-text-field
        name="name"
        autocomplete="off"
        [maxlength]="nameMax"
        [label]="t('exemption.person.name')"
        [hint]="t('exemption.person.hint')"
        [error]="problem && t(problem.key, problem.params)"
        [(value)]="name"
      />
      <div class="pn-sheet-actions">
        @if (!online()) {
          <p pnSheetOffline [id]="offlineId">{{ t('offline.sheetHint') }}</p>
        }
        @if (formError(); as failure) {
          <pn-banner tone="danger" [title]="t('error.notSaved.title')">
            {{ t(failure.key, failure.params) }}
          </pn-banner>
        }
        <button
          pnButton
          type="submit"
          variant="filled"
          size="lg"
          block
          [loading]="showSaving()"
          [disabled]="busy() || !online()"
          [attr.aria-describedby]="online() ? null : offlineId"
        >
          {{ t('exemption.person.add') }}
        </button>
      </div>
    </form>
  `,
})
export class PersonSheet {
  private readonly data = inject(PN_SHEET_DATA) as PersonSheetData;
  private readonly ref = inject(PnSheetRef<PersonInfo | 'gone'>);
  private readonly exemption = inject(ExemptionService);
  private readonly now = inject(CLOCK);
  protected readonly online = inject(Connectivity).online;

  protected readonly offlineId = `ft-person-offline-${++nextId}`;
  protected readonly nameMax = PERSON_NAME_MAX_LENGTH;

  private id = clientId(this.now());
  protected readonly name = signal('');
  protected readonly error = signal<Message | undefined>(undefined);
  protected readonly formError = signal<Message | null>(null);
  /** What is on its way. */
  private readonly sending = signal<'save' | null>(null);
  protected readonly busy = computed(() => this.sending() !== null);
  protected readonly showSaving = delayedLoading(
    computed(() => this.sending() === 'save'),
    LOADING_DELAY.button,
  );
  private readonly focusError = errorFocus();

  constructor() {
    const subscription = inject(SessionService).ended.subscribe(() => this.ref.close());
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online()) return;
    this.formError.set(null);
    const name = this.name().trim();
    this.error.set(nameError(name, this.nameMax) ?? undefined);
    if (this.error()) return this.focusError();
    this.sending.set('save');
    try {
      this.ref.close(await this.exemption.addPerson(this.data.householdId, { id: this.id, name }));
    } catch (error) {
      this.failed(error);
    } finally {
      this.sending.set(null);
    }
  }

  private failed(error: unknown): void {
    if (isGone(error)) return this.ref.close('gone');
    // Probably stored by an earlier try: the picker shows the person.
    if (hasErrorCode(error, ErrorCode.ID_CONFLICT)) void this.exemption.load();
    const fields = fieldMessages(error);
    if (fields['id']) this.id = clientId(this.now());
    this.error.set(fields['name']);
    if (!fields['name']) this.formError.set(fields['id'] ?? sheetError(error));
    this.focusError();
  }
}
