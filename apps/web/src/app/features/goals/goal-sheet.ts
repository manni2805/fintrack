import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  ACCOUNT_UNKNOWN,
  ErrorCode,
  GOAL_NAME_MAX_LENGTH,
  type GoalIcon,
  type GoalInfo,
  MAX_GOAL_TARGET_CENTS,
  MAX_REPEAT_EVERY,
  MIN_GOAL_TARGET_CENTS,
  type RepeatRule,
} from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnFieldGroup } from '@manni2805/pane/field-group';
import { type PnSelectOption, PnSelect } from '@manni2805/pane/select';
import { PN_SHEET_DATA, PnSheetOffline, PnSheetRef } from '@manni2805/pane/sheet';
import { PnTextField } from '@manni2805/pane/text-field';
import { AmountField } from '../../building-blocks/amount-field/amount-field';
import { IconPicker } from '../../building-blocks/icon-picker/icon-picker';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { AccountsService } from '../../core/accounts/accounts.service';
import { ApiError } from '../../core/api/api-error';
import { type Message, fieldMessage, fieldMessages, nameError } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { clientId } from '../../core/client-id';
import { CLOCK } from '../../core/clock';
import { FormatService } from '../../core/format/format.service';
import { GoalsService } from '../../core/goals/goals.service';
import { Connectivity } from '../../core/network/connectivity';
import { isGone, sheetError } from '../household/household-feedback';
import { DueDateField } from './due-date-field';
import { RepeatField } from './repeat-field';

/** The household that gets the goal. */
export interface GoalSheetData {
  householdId: string;
}

/** The fields that can show an error of the API; any other field error goes above the button. */
const FIELDS = ['name', 'icon', 'targetCents', 'accountId', 'dueDate', 'repeatRule'] as const;
type Field = (typeof FIELDS)[number];

let nextId = 0;

/**
 * B01 · Create savings goal.
 *
 * The id of a new goal is made here when the sheet opens, so sending the form again after a lost
 * answer does not create a second goal (ADR 0017); after the server has refused the time in it,
 * the next try takes a new one. Closes with the goal as the API returned it, or with `gone` when
 * the user can no longer see the goals (404).
 */
@Component({
  selector: 'ft-goal-sheet',
  imports: [
    AmountField,
    DueDateField,
    IconPicker,
    PnBanner,
    PnButton,
    PnFieldGroup,
    PnSelect,
    PnSheetOffline,
    PnTextField,
    ReactiveFormsModule,
    RepeatField,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ft-form" novalidate (submit)="save($event)" *transloco="let t">
      @let problems = errors();
      <pn-text-field
        name="name"
        autocomplete="off"
        [maxlength]="nameMax"
        [label]="t('goal.field.name')"
        [placeholder]="t('goal.field.namePlaceholder')"
        [error]="problems.name && t(problems.name.key, problems.name.params)"
        [(value)]="name"
      />
      <pn-field-group
        [label]="t('goal.icon')"
        [error]="problems.icon && t(problems.icon.key, problems.icon.params)"
      >
        <ft-icon-picker [label]="t('goal.icon')" [(value)]="icon" />
      </pn-field-group>
      <ft-amount-field
        name="target"
        [label]="t('goal.field.target')"
        [placeholder]="format.amountText(0)"
        [error]="problems.targetCents && t(problems.targetCents.key, problems.targetCents.params)"
        [formControl]="target"
      />
      <pn-select
        name="account"
        [label]="t('goal.field.account')"
        [placeholder]="t('goal.field.accountPlaceholder')"
        [hint]="t('goal.field.accountHint')"
        [options]="accountOptions()"
        [error]="problems.accountId && t(problems.accountId.key, problems.accountId.params)"
        [(value)]="accountId"
      />
      <ft-due-date-field
        [error]="problems.dueDate && t(problems.dueDate.key, problems.dueDate.params)"
        [(value)]="dueDate"
      />
      <ft-repeat-field
        [error]="problems.repeatRule && t(problems.repeatRule.key, problems.repeatRule.params)"
        [(value)]="repeatRule"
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
          [disabled]="busy() || !online()"
          [attr.aria-describedby]="online() ? null : offlineId"
        >
          {{ t('goal.create') }}
        </button>
      </div>
    </form>
  `,
})
export class GoalSheet {
  private readonly data = inject(PN_SHEET_DATA) as GoalSheetData;
  private readonly ref = inject(PnSheetRef<GoalInfo | 'gone'>);
  private readonly goals = inject(GoalsService);
  private readonly accounts = inject(AccountsService);
  private readonly now = inject(CLOCK);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;

  protected readonly offlineId = `ft-goal-offline-${++nextId}`;
  protected readonly nameMax = GOAL_NAME_MAX_LENGTH;

  private id = clientId(this.now());
  protected readonly name = signal('');
  protected readonly icon = signal<string | null>('target');
  protected readonly target = new FormControl<number | null>(null, [
    Validators.required,
    Validators.min(MIN_GOAL_TARGET_CENTS),
    Validators.max(MAX_GOAL_TARGET_CENTS),
  ]);
  protected readonly accountOptions = computed<PnSelectOption[]>(() =>
    (this.accounts.list() ?? []).map(({ id, name }) => ({ value: id, label: name })),
  );
  /** A single account is the only choice; among several the user decides. */
  protected readonly accountId = signal(
    this.accountOptions().length === 1 ? this.accountOptions()[0]?.value : undefined,
  );
  protected readonly dueDate = signal<string | null | undefined>(null);
  protected readonly repeatRule = signal<RepeatRule | undefined>({ type: 'none' });

  protected readonly errors = signal<Partial<Record<Field, Message>>>({});
  protected readonly formError = signal<Message | null>(null);
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);

  constructor() {
    const subscription = inject(SessionService).ended.subscribe(() => this.ref.close());
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online()) return;
    this.formError.set(null);
    this.target.markAsTouched();
    const values = this.values();
    if (!values || this.target.invalid) return;
    this.busy.set(true);
    try {
      this.ref.close(await this.goals.create(this.data.householdId, { id: this.id, ...values }));
    } catch (error) {
      this.failed(error);
    } finally {
      this.busy.set(false);
    }
  }

  /** The form as the API takes it; `null` with the errors at their fields when something is missing. */
  private values() {
    const name = this.name().trim();
    const accountId = this.accountId();
    const dueDate = this.dueDate();
    const repeatRule = this.repeatRule();
    this.errors.set({
      name: nameError(name, this.nameMax) ?? undefined,
      accountId: accountId ? undefined : fieldMessage('IS_NOT_EMPTY'),
      dueDate: dueDate === undefined ? { key: 'goal.dateMissing', params: {} } : undefined,
      repeatRule: repeatRule
        ? undefined
        : { key: 'goal.everyInvalid', params: { max: MAX_REPEAT_EVERY } },
    });
    if (this.errors().name || !accountId || dueDate === undefined || !repeatRule) return null;
    return {
      name,
      icon: this.icon() as GoalIcon,
      targetCents: this.target.value ?? 0,
      accountId,
      dueDate,
      repeatRule,
    };
  }

  private failed(error: unknown): void {
    if (isGone(error)) return this.ref.close('gone');
    // Probably stored by an earlier try: the list shows it.
    if (error instanceof ApiError && error.code === ErrorCode.ID_CONFLICT) void this.goals.load();
    if (error instanceof ApiError && error.fieldErrors['accountId']?.code === ACCOUNT_UNKNOWN) {
      void this.accounts.load();
    }
    const fields = fieldMessages(error);
    if (fields['id']) this.id = clientId(this.now());
    // An error in a part of the rhythm (`repeatRule.every`) belongs to its field.
    const errors = Object.fromEntries(
      Object.entries(fields).map(([path, message]) => [path.split('.')[0], message]),
    ) as Partial<Record<Field, Message>>;
    this.errors.set(errors);
    if (!FIELDS.some((field) => errors[field])) {
      this.formError.set(fields['id'] ?? sheetError(error));
    }
  }
}
