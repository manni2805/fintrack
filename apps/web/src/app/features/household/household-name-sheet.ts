import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { HOUSEHOLD_NAME_MAX_LENGTH, type HouseholdDetail } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PN_SHEET_DATA, PnSheetOffline, PnSheetRef } from '@manni2805/pane/sheet';
import { PnTextField } from '@manni2805/pane/text-field';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import {
  type Message,
  errorMessage,
  fieldMessage,
  fieldMessages,
} from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { type KnownHousehold, HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { HouseholdFeedback, isGone } from './household-feedback';

/** Without a household the sheet creates one (B18); with one it renames it (B19). */
export interface HouseholdNameSheetData {
  household?: Pick<KnownHousehold, 'id' | 'name'>;
}

let nextId = 0;

/**
 * B18 · Create household and B19 · Rename household: one name field (1–30 characters, trimmed),
 * sheets opened with `PnSheet.open()`. An empty or too long name is refused here; the API checks
 * the name against the user's other households (field error `HOUSEHOLD_NAME_TAKEN`). Creating
 * makes the new household active on the server, so the session and the list are read again; the
 * sheet closes with the household. The private household shows its translated default name until
 * it is renamed. Offline the primary action is disabled with the offline line; a failed save keeps
 * the input; a household that is gone (404) closes the sheet.
 */
@Component({
  selector: 'ft-household-name-sheet',
  imports: [PnBanner, PnButton, PnSheetOffline, PnTextField, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ft-form" novalidate (submit)="save($event)" *transloco="let t">
      @if (!renaming) {
        <p class="t-body">{{ t('household.createText') }}</p>
      }
      @let nameError = errors()['name'];
      <pn-text-field
        name="name"
        autocomplete="off"
        [maxlength]="maxLength"
        [label]="t('household.field.name')"
        [placeholder]="t('household.field.namePlaceholder')"
        [error]="nameError ? t(nameError.key, nameError.params) : undefined"
        [(value)]="name"
      />
      <div class="pn-sheet-actions">
        @if (!online()) {
          <p pnSheetOffline [id]="offlineId">{{ t('offline.sheetHint') }}</p>
        }
        @if (formError(); as error) {
          <pn-banner tone="danger" [title]="t('error.notSaved.title')">
            {{ t(error.key, error.params) }}
          </pn-banner>
        }
        <button
          pnButton
          type="submit"
          variant="filled"
          size="lg"
          block
          [loading]="showBusy()"
          [disabled]="busy() || !online() || !changed()"
          [attr.aria-describedby]="online() ? null : offlineId"
        >
          {{ t(renaming ? 'household.saveName' : 'household.create') }}
        </button>
      </div>
    </form>
  `,
})
export class HouseholdNameSheet {
  private readonly data = (inject(PN_SHEET_DATA, { optional: true }) ??
    {}) as HouseholdNameSheetData;
  private readonly ref = inject(PnSheetRef<HouseholdDetail>);
  private readonly households = inject(HouseholdsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly transloco = inject(TranslocoService);
  protected readonly online = inject(Connectivity).online;
  protected readonly offlineId = `ft-household-name-offline-${++nextId}`;
  protected readonly maxLength = HOUSEHOLD_NAME_MAX_LENGTH;
  protected readonly renaming = this.data.household !== undefined;
  private readonly initial: string = this.data.household
    ? (this.data.household.name ?? this.transloco.translate<string>('household.privateName'))
    : '';

  protected readonly name = signal(this.initial);
  protected readonly changed = computed(
    () => !this.renaming || this.name().trim() !== this.initial,
  );
  private readonly focusError = errorFocus();
  protected readonly errors = signal<Record<string, Message>>({});
  protected readonly formError = signal<Message | null>(null);
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);

  constructor() {
    const subscription = inject(SessionService).ended.subscribe(() => this.ref.close());
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online() || !this.changed()) return;
    this.errors.set({});
    this.formError.set(null);
    const name = this.name().trim();
    const tooLong = [...name].length > this.maxLength;
    if (name === '' || tooLong) {
      this.errors.set({ name: fieldMessage(tooLong ? 'MAX_LENGTH' : 'IS_NOT_EMPTY') });
      this.focusError();
      return;
    }
    this.busy.set(true);
    try {
      const household = this.data.household
        ? await this.households.update(this.data.household.id, { name })
        : await this.households.create(name);
      this.feedback.done(this.renaming ? 'household.renamed' : 'household.created');
      this.ref.close(household);
    } catch (error) {
      if (isGone(error)) {
        await this.feedback.gone();
        this.ref.close();
        return;
      }
      const fields = fieldMessages(error);
      if (Object.keys(fields).length > 0) this.errors.set(fields);
      else this.formError.set(errorMessage(error));
      this.focusError();
    } finally {
      this.busy.set(false);
    }
  }
}
