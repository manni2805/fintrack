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
import {
  ErrorCode,
  type ExemptionHolderPerson,
  type ExemptionYearInfo,
  type PersonInfo,
  exemptionAllowanceCents,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnFieldGroup } from '@manni2805/pane/field-group';
import { PnRadioGroup } from '@manni2805/pane/radio-group';
import { type PnSelectOption, PnSelect } from '@manni2805/pane/select';
import { PN_SHEET_DATA, PnSheetOffline } from '@manni2805/pane/sheet';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { ApiError, hasErrorCode } from '../../core/api/api-error';
import { type Message, fieldMessage, fieldMessages } from '../../core/api/error-message';
import { clientId } from '../../core/client-id';
import { CLOCK } from '../../core/clock';
import { ExemptionService } from '../../core/exemption/exemption.service';
import { Connectivity } from '../../core/network/connectivity';
import { LanguageService } from '../../i18n/language.service';
import { isGone, sheetError } from '../household/household-feedback';
import { SharedWhere } from './shared-where';
import { SheetOutcome } from './sheet-outcome';

export interface AssessmentSheetData {
  householdId: string;
  /** Whose year: one person, or the two of a couple. The first one stays in it. */
  persons: ExemptionHolderPerson[];
  taxYear: number;
  /** Opens B32 above this sheet; ends with the new person, if there is one. */
  addPerson: () => Promise<PersonInfo | undefined>;
}

type Mode = 'single' | 'joint';

/** The value of the last option of the partner, which opens B32; no id looks like it. */
const ADD_PERSON = 'add-person';

let nextId = 0;

/**
 * B15 · Assessment: whether the year belongs to one person or to a couple. It takes its orders along.
 * Without a year, saving starts one. Ends with the year, whose holder the page shows then.
 *
 * A person has one year per tax year. One of the partner with orders stands in the way, and the sheet
 * says so; one without orders holds nothing, so saving deletes it first.
 */
@Component({
  selector: 'ft-assessment-sheet',
  imports: [
    PnBanner,
    PnButton,
    PnFieldGroup,
    PnRadioGroup,
    PnSelect,
    PnSheetOffline,
    SharedWhere,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ft-form" novalidate (submit)="save($event)" *transloco="let t">
      <p class="t-body ft-long-name">
        {{ t('exemption.orderForm.about', { year: data.taxYear, name: names }) }}
      </p>
      <pn-field-group [label]="t('exemption.assessment.title')">
        <pn-radio-group
          [label]="t('exemption.assessment.title')"
          [options]="modes()"
          [value]="mode()"
          (valueChange)="chooseMode($event)"
        />
      </pn-field-group>
      @if (mode() === 'joint') {
        @let wrong = partnerError();
        <pn-select
          #partnerSelect
          name="partner"
          [label]="t('exemption.assessment.partner')"
          [placeholder]="t('exemption.assessment.partnerPlaceholder')"
          [options]="partners()"
          [error]="wrong && t(wrong.key, wrong.params)"
          [value]="partner()"
          (valueChange)="choosePartner($event)"
        />
      } @else if (ordersStay()) {
        <p class="t-footnote ft-muted ft-long-name">
          {{ t('exemption.assessment.ordersStay', { name: first.name }) }}
        </p>
      }
      <ft-shared-where [householdId]="data.householdId" [from]="owners()" [to]="nextOwners()" />
      <div class="pn-sheet-actions">
        @if (!online()) {
          <p pnSheetOffline [id]="offlineId">{{ t('offline.sheetHint') }}</p>
        }
        @if (blocked(); as reason) {
          <pn-banner tone="warning" [id]="blockedId">{{ t(reason.key, reason.params) }}</pn-banner>
        } @else if (formError(); as error) {
          <pn-banner tone="danger" [title]="t('error.notSaved.title')">
            {{ t(error.key, error.params) }}
          </pn-banner>
        } @else if (replaced(); as params) {
          <pn-banner tone="info">{{ t('exemption.assessment.replaces', params) }}</pn-banner>
        }
        <button
          pnButton
          type="submit"
          variant="filled"
          size="lg"
          block
          [loading]="showSaving()"
          [disabled]="busy() || !online() || !changed() || blocked() !== null"
          [attr.aria-describedby]="!online() ? offlineId : blocked() ? blockedId : null"
        >
          {{ t('common.save') }}
        </button>
      </div>
    </form>
  `,
})
export class AssessmentSheet {
  protected readonly data = inject(PN_SHEET_DATA) as AssessmentSheetData;
  private readonly exemption = inject(ExemptionService);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly now = inject(CLOCK);
  protected readonly online = inject(Connectivity).online;
  private readonly outcome = new SheetOutcome<ExemptionYearInfo>(this.data.householdId, () =>
    this.exemption.refresh(),
  );

  protected readonly offlineId = `ft-assessment-offline-${++nextId}`;
  protected readonly blockedId = `ft-assessment-blocked-${nextId}`;
  protected readonly names = this.data.persons.map(({ name }) => name).join(' & ');
  protected readonly first = this.data.persons[0] as ExemptionHolderPerson;

  private yearId = clientId(this.now());
  /** The year of the first person, alone or with a partner; `null` as long as there is none. */
  private readonly year = computed(() => this.exemption.yearWith(this.first.id, this.data.taxYear));
  /** Whose year it is now. */
  protected readonly owners = computed(() => this.year()?.holder.persons ?? this.data.persons);

  protected readonly mode = signal<Mode>(this.owners().length > 1 ? 'joint' : 'single');
  protected readonly partner = signal<string | undefined>(
    this.owners().find(({ id }) => id !== this.first.id)?.id,
  );
  private readonly partnerSelect = viewChild<PnSelect>('partnerSelect');

  private readonly others = computed(() =>
    (this.exemption.persons() ?? []).filter(({ id }) => id !== this.first.id),
  );
  protected readonly partners = computed<PnSelectOption[]>(() => [
    ...this.others().map(({ id, name }) => ({ value: id, label: name })),
    { value: ADD_PERSON, label: this.text('exemption.person.addOption') },
  ]);
  /** The chosen partner, as long as they exist. */
  private readonly partnerPerson = computed(() =>
    this.mode() === 'joint' ? this.others().find(({ id }) => id === this.partner()) : undefined,
  );
  protected readonly modes = computed(() =>
    (['single', 'joint'] as const).map((value) => {
      const amountCents = this.allowance(value);
      const label =
        amountCents === undefined
          ? this.text(`exemption.mode.${value}`)
          : this.text(`exemption.assessment.${value}`, { amountCents });
      return { value, label };
    }),
  );

  /** A try was sent: its answer may have got lost, so the same choice can be sent again. */
  private readonly tried = signal(false);
  protected readonly changed = computed(() => {
    const owners = this.owners();
    if (this.tried() || (this.mode() === 'joint') !== owners.length > 1) return true;
    return this.mode() === 'joint' && !owners.some(({ id }) => id === this.partner());
  });

  /** Another year of the partner in this tax year. */
  private readonly partnerYear = computed(() => {
    const partner = this.partnerPerson();
    const year = partner && this.exemption.yearWith(partner.id, this.data.taxYear);
    return year && year.id !== this.year()?.id ? year : null;
  });
  /** Why the choice cannot be saved, and what to do. */
  protected readonly blocked = computed<Message | null>(() => {
    const { taxYear } = this.data;
    const partner = this.partnerPerson();
    if (partner && (this.partnerYear()?.orderCount ?? 0) > 0) {
      return {
        key: 'exemption.assessment.partnerHasYear',
        params: { name: partner.name, year: taxYear, next: taxYear + 1 },
      };
    }
    const allowanceCents = this.allowance('single');
    const distributedCents = this.year()?.distributedCents ?? 0;
    return this.mode() === 'single' &&
      allowanceCents !== undefined &&
      distributedCents > allowanceCents
      ? tooMuch(distributedCents, allowanceCents)
      : null;
  });
  /** A joint year without orders that goes when the partner changes the couple. */
  protected readonly replaced = computed(() => {
    const persons = this.partnerYear()?.holder.persons ?? [];
    return persons.length > 1
      ? { names: persons.map(({ name }) => name).join(' & '), year: this.data.taxYear }
      : null;
  });
  /** Whose year it will be; `null` as long as the choice cannot be saved. */
  protected readonly nextOwners = computed(() => {
    const partner = this.partnerPerson();
    if (this.blocked() || (this.mode() === 'joint' && !partner)) return null;
    return partner ? [this.first, partner] : [this.first];
  });
  protected readonly ordersStay = computed(
    () => !this.blocked() && this.owners().length > 1 && (this.year()?.orderCount ?? 0) > 0,
  );

  protected readonly partnerError = signal<Message | undefined>(undefined);
  protected readonly formError = signal<Message | null>(null);
  protected readonly busy = signal(false);
  protected readonly showSaving = delayedLoading(this.busy, LOADING_DELAY.button);
  private readonly focusError = errorFocus();

  constructor() {
    void this.exemption.loadAllowances();
  }

  /** The allowance of the tax year of the sheet, not of today. */
  private allowance(mode: Mode): number | undefined {
    return exemptionAllowanceCents(this.exemption.allowances() ?? [], this.data.taxYear, mode);
  }

  protected chooseMode(mode: string | undefined): void {
    this.mode.set(mode === 'joint' ? 'joint' : 'single');
    this.clearErrors();
  }

  protected choosePartner(id: string | undefined): void {
    if (id === ADD_PERSON) return void this.addPartner();
    this.partner.set(id);
    this.clearErrors();
  }

  /** “Add person …” is no choice: the select goes back at once to the partner it had. */
  private async addPartner(): Promise<void> {
    this.partnerSelect()?.value.set(this.partner());
    const person = await this.data.addPerson();
    if (person && !this.destroyRef.destroyed) this.choosePartner(person.id);
  }

  private clearErrors(): void {
    this.partnerError.set(undefined);
    this.formError.set(null);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online() || !this.changed() || this.blocked()) return;
    this.clearErrors();
    const partner = this.partnerPerson();
    if (this.mode() === 'joint' && !partner) {
      this.partnerError.set(fieldMessage('IS_NOT_EMPTY'));
      return this.focusError();
    }
    const personIds = [this.first.id, ...(partner ? [partner.id] : [])];
    this.busy.set(true);
    try {
      const inTheWay = this.partnerYear();
      if (inTheWay) await this.exemption.removeYear(inTheWay.id);
      this.tried.set(true);
      this.outcome.done(await this.send(personIds), 'exemption.assessment.saved');
    } catch (error) {
      await this.failed(error);
    } finally {
      this.busy.set(false);
    }
  }

  private send(personIds: string[]): Promise<ExemptionYearInfo> {
    const { householdId, taxYear } = this.data;
    const year = this.year();
    return year
      ? this.exemption.assess(year.id, personIds)
      : this.exemption.startYear(householdId, { id: this.yearId, taxYear, personIds });
  }

  private async failed(error: unknown): Promise<void> {
    if (!this.outcome.failed(error)) return;
    const fields = fieldMessages(error);
    if (fields['id'] || hasErrorCode(error, ErrorCode.ID_CONFLICT)) {
      this.yearId = clientId(this.now());
    }
    if (fields['personIds']) {
      this.partnerError.set(fields['personIds']);
      this.focusPartner();
      await this.exemption.refresh();
      // Not the partner, but the person of the sheet was deleted elsewhere.
      const known = this.exemption.persons()?.some(({ id }) => id === this.first.id) ?? true;
      if (!known || this.mode() === 'single') this.outcome.gone('exemption.person.gone');
      return;
    }
    this.formError.set(fields['id'] ?? this.message(error));
    // Fresh data may disable “Save”, so the focus goes to the choice that has to change.
    if (hasErrorCode(error, ErrorCode.EXEMPTION_PARTNER_HAS_YEAR)) this.focusPartner();
    else if (hasErrorCode(error, ErrorCode.EXEMPTION_ALLOWANCE_EXCEEDED))
      this.focusOn('input:checked');
    else this.focusError();
  }

  private message(error: unknown): Message {
    if (isGone(error)) {
      // The year was deleted elsewhere: without it the next try starts a new one.
      void this.exemption.refresh();
      return { key: 'exemption.orderForm.yearGone', params: { year: this.data.taxYear } };
    }
    if (error instanceof ApiError && hasErrorCode(error, ErrorCode.EXEMPTION_ALLOWANCE_EXCEEDED)) {
      const { distributedCents, allowanceCents } = error.params;
      return tooMuch(Number(distributedCents), Number(allowanceCents));
    }
    return sheetError(error);
  }

  private focusPartner(): void {
    this.focusOn('select');
  }

  private focusOn(selector: string): void {
    this.focusError(this.host.querySelector<HTMLElement>(selector) ?? undefined);
  }

  private text(key: string, params: Record<string, unknown> = {}): string {
    this.language.lang();
    return this.transloco.translate(key, params);
  }
}

/** The orders do not fit into the single allowance: how much has to go. */
const tooMuch = (distributedCents: number, allowanceCents: number): Message => ({
  key: 'exemption.assessment.tooMuch',
  params: { distributedCents, allowanceCents, excessCents: distributedCents - allowanceCents },
});
