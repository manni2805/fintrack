import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ErrorCode, PERSON_NAME_MAX_LENGTH, type PersonInfo } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnDialog } from '@manni2805/pane/dialog';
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

/** With a person the sheet edits them, with the user's private household it adds one there. */
export type PersonSheetData = { householdId: string } | { person: PersonInfo };
/** The person as saved; `gone` when they, or the household, no longer exist (404). */
export type PersonSheetResult = PersonInfo | 'deleted' | 'gone';

/** The person has got a year, or a year of theirs an order, e.g. on another device. */
const GOT_A_YEAR = [ErrorCode.PERSON_HAS_HOLDERS, ErrorCode.EXEMPTION_YEAR_HAS_ORDERS];

let nextId = 0;

/**
 * B32 · Add person: somebody without an account whose tax exemption the user keeps.
 *
 * The id is made here when the sheet opens, so sending the form again after a lost answer does not
 * create a second person (ADR 0017); after the server has refused the time in it, the next try takes a
 * new one. In edit mode it renames the person or, after a question, deletes them for good, together
 * with their years without orders; a person with orders, alone or in a couple, cannot be deleted.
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
          [disabled]="busy() || !online() || !changed()"
          [attr.aria-describedby]="online() ? null : offlineId"
        >
          {{ t(person ? 'common.saveChanges' : 'exemption.person.add') }}
        </button>
        @if (person; as edited) {
          <button
            #deleteButton
            pnButton
            type="button"
            variant="destructive"
            size="lg"
            block
            aria-haspopup="dialog"
            [loading]="showDeleting()"
            [disabled]="busy() || !online() || !deletable()"
            [attr.aria-describedby]="hasOrders() ? blockedId : online() ? null : offlineId"
            (click)="remove(edited)"
          >
            {{ t('exemption.person.delete.action') }}
          </button>
          @if (hasOrders()) {
            <p class="t-footnote ft-muted ft-sheet-reason ft-long-name" [id]="blockedId">
              {{ t('exemption.person.delete.blocked', { name: edited.name }) }}
            </p>
          }
        }
      </div>
    </form>
  `,
})
export class PersonSheet {
  private readonly data = inject(PN_SHEET_DATA) as PersonSheetData;
  /** The person to edit; `null` when adding one. */
  protected readonly person = 'person' in this.data ? this.data.person : null;
  private readonly ref = inject(PnSheetRef<PersonSheetResult>);
  private readonly exemption = inject(ExemptionService);
  private readonly dialog = inject(PnDialog);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly now = inject(CLOCK);
  protected readonly online = inject(Connectivity).online;

  protected readonly offlineId = `ft-person-offline-${++nextId}`;
  protected readonly blockedId = `ft-person-blocked-${nextId}`;
  protected readonly nameMax = PERSON_NAME_MAX_LENGTH;

  private id = clientId(this.now());
  protected readonly name = signal(this.person?.name ?? '');
  /** The answer to a rename may have got lost: then the old name is a change as well. */
  private readonly tried = signal(false);
  protected readonly changed = computed(
    () => this.tried() || this.name().trim() !== this.person?.name,
  );
  private readonly years = computed(() =>
    this.person === null ? [] : this.exemption.yearsOf(this.person.id),
  );
  protected readonly hasOrders = computed(() =>
    this.years().some(({ orderCount }) => orderCount > 0),
  );
  protected readonly deletable = computed(
    () => this.exemption.years() !== null && !this.hasOrders(),
  );
  protected readonly error = signal<Message | undefined>(undefined);
  protected readonly formError = signal<Message | null>(null);
  /** What is on its way. */
  private readonly sending = signal<'save' | 'delete' | null>(null);
  protected readonly busy = computed(() => this.sending() !== null);
  protected readonly showSaving = delayedLoading(
    computed(() => this.sending() === 'save'),
    LOADING_DELAY.button,
  );
  protected readonly showDeleting = delayedLoading(
    computed(() => this.sending() === 'delete'),
    LOADING_DELAY.button,
  );
  private readonly nameField = viewChild.required(PnTextField, { read: ElementRef<HTMLElement> });
  private readonly deleteButton = viewChild('deleteButton', { read: ElementRef<HTMLElement> });
  private readonly focusError = errorFocus();

  constructor() {
    const subscription = inject(SessionService).ended.subscribe(() => this.ref.close());
    this.destroyRef.onDestroy(() => subscription.unsubscribe());
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online() || !this.changed()) return;
    this.formError.set(null);
    const name = this.name().trim();
    this.error.set(nameError(name, this.nameMax) ?? undefined);
    if (this.error()) return this.focusError();
    this.sending.set('save');
    try {
      this.ref.close(await this.send(name));
    } catch (error) {
      this.failed(error);
    } finally {
      this.sending.set(null);
    }
  }

  private send(name: string): Promise<PersonInfo> {
    if ('householdId' in this.data) {
      return this.exemption.addPerson(this.data.householdId, { id: this.id, name });
    }
    this.tried.set(true);
    return this.exemption.renamePerson(this.data.person.id, name);
  }

  /** Asks, then deletes the person for good; a name that was changed in the form is dropped. */
  protected async remove({ id, name }: PersonInfo): Promise<void> {
    const years = this.years();
    const joint = years.filter(({ holder }) => holder.assessment === 'joint');
    const params = { name, years: joint.map(({ taxYear }) => taxYear).join(', ') };
    const t = (key: string) => this.transloco.translate<string>(key, params);
    const text = t('exemption.person.delete.text');
    const confirmed = await this.dialog.confirm({
      title: t('exemption.person.delete.title'),
      text: joint.length > 0 ? `${t('exemption.person.delete.joint')} ${text}` : text,
      confirmLabel: t('exemption.person.delete.action'),
      cancelLabel: t('common.cancel'),
      kind: 'destructive',
    });
    if (!confirmed || this.destroyRef.destroyed || this.busy() || !this.online()) return;
    this.formError.set(null);
    this.sending.set('delete');
    try {
      for (const year of years) await this.exemption.removeYear(year.id);
      await this.exemption.deletePerson(id);
      this.ref.close('deleted');
    } catch (error) {
      if (isGone(error)) return this.ref.close('gone');
      const changed = GOT_A_YEAR.some((code) => hasErrorCode(error, code));
      if (changed) await this.exemption.refresh();
      this.formError.set(
        changed ? { key: 'exemption.person.delete.changed', params: { name } } : sheetError(error),
      );
      // With orders the button is disabled and says why, so the focus goes to the name.
      const field = this.nameField().nativeElement.querySelector('input') ?? undefined;
      this.focusError(this.deletable() ? this.deleteButton()?.nativeElement : field);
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
