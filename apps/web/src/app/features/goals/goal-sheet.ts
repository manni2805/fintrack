import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  ACCOUNT_UNKNOWN,
  ErrorCode,
  GOAL_NAME_MAX_LENGTH,
  type GoalCreateRequest,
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
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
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

/** With a goal the sheet edits it, with a household it creates a goal there. */
export type GoalSheetData = { householdId: string } | { goal: GoalInfo };

/** The fields that can show an error of the API; any other field error goes above the button. */
const FIELDS = ['name', 'icon', 'targetCents', 'accountId', 'dueDate', 'repeatRule'] as const;
type Field = (typeof FIELDS)[number];

let nextId = 0;

/** Whether two values of the form are the same; a rhythm has parts. */
function same(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return a === b;
  const [x, y] = [a, b] as [Record<string, unknown>, Record<string, unknown>];
  return ['type', 'every', 'unit'].every((part) => x[part] === y[part]);
}

/**
 * B01 · Create savings goal, also used to edit one (B02). Editing sends only what changed; a member
 * who cannot see the accounts gets no account field.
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
      @if (goal) {
        <pn-banner tone="info">{{ t('goal.depositsKept') }}</pn-banner>
      }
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
        [attr.data-invalid]="problems.icon ? '' : null"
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
      @if (hasAccount) {
        <pn-select
          name="account"
          [label]="t('goal.field.account')"
          [placeholder]="t('goal.field.accountPlaceholder')"
          [hint]="t('goal.field.accountHint')"
          [options]="accountOptions()"
          [error]="problems.accountId && t(problems.accountId.key, problems.accountId.params)"
          [(value)]="accountId"
        />
      }
      <ft-due-date-field
        [error]="problems.dueDate && t(problems.dueDate.key, problems.dueDate.params)"
        [(value)]="dueDate"
      />
      <ft-repeat-field
        [hint]="restarts() ? t('goal.restartsHint', { zero: format.money(0) }) : undefined"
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
          [disabled]="busy() || !online() || !changed()"
          [attr.aria-describedby]="online() ? null : offlineId"
        >
          {{ t(goal ? 'common.saveChanges' : 'goal.create') }}
        </button>
      </div>
    </form>
  `,
})
export class GoalSheet {
  private readonly data = inject(PN_SHEET_DATA) as GoalSheetData;
  /** The goal to edit; `null` when creating one. */
  protected readonly goal = 'goal' in this.data ? this.data.goal : null;
  /** Every goal has an account; `null` stands for one that the user cannot see. */
  protected readonly hasAccount = this.goal?.accountId !== null;
  private readonly ref = inject(PnSheetRef<GoalInfo | 'gone'>);
  private readonly goals = inject(GoalsService);
  private readonly accounts = inject(AccountsService);
  private readonly now = inject(CLOCK);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;

  protected readonly offlineId = `ft-goal-offline-${++nextId}`;
  protected readonly nameMax = GOAL_NAME_MAX_LENGTH;

  private id = clientId(this.now());
  protected readonly name = signal(this.goal?.name ?? '');
  protected readonly icon = signal<string | null>(this.goal?.icon ?? 'target');
  protected readonly target = new FormControl<number | null>(this.goal?.targetCents ?? null, [
    Validators.required,
    Validators.min(MIN_GOAL_TARGET_CENTS),
    Validators.max(MAX_GOAL_TARGET_CENTS),
  ]);
  private readonly targetCents = toSignal(this.target.valueChanges, {
    initialValue: this.target.value,
  });
  protected readonly accountOptions = computed<PnSelectOption[]>(() =>
    (this.accounts.list() ?? []).map(({ id, name }) => ({ value: id, label: name })),
  );
  /** A single account is the only choice; among several the user decides. */
  protected readonly accountId = signal(
    this.goal?.accountId ??
      (this.accountOptions().length === 1 ? this.accountOptions()[0]?.value : undefined),
  );
  protected readonly dueDate = signal<string | null | undefined>(this.goal?.dueDate ?? null);
  protected readonly repeatRule = signal<RepeatRule | undefined>(
    this.goal?.repeatRule ?? { type: 'none' },
  );
  protected readonly restarts = computed(
    () => this.goal !== null && (this.repeatRule()?.type ?? 'custom') !== 'none',
  );

  private readonly form = computed(() => ({
    name: this.name().trim(),
    icon: this.icon() as GoalIcon,
    targetCents: this.targetCents(),
    ...(this.hasAccount && { accountId: this.accountId() }),
    dueDate: this.dueDate(),
    repeatRule: this.repeatRule(),
  }));
  /** What differs from the goal; everything when creating one. */
  private readonly changes = computed(() => {
    const goal = this.goal;
    const form = Object.entries(this.form());
    return goal ? form.filter(([key, value]) => !same(value, goal[key as keyof GoalInfo])) : form;
  });
  protected readonly changed = computed(() => this.changes().length > 0);

  protected readonly errors = signal<Partial<Record<Field, Message>>>({});
  protected readonly formError = signal<Message | null>(null);
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);
  private readonly focusError = errorFocus();

  constructor() {
    const subscription = inject(SessionService).ended.subscribe(() => this.ref.close());
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online() || !this.changed()) return;
    this.formError.set(null);
    this.target.markAsTouched();
    this.errors.set(this.check());
    if (this.target.invalid || FIELDS.some((field) => this.errors()[field])) {
      return this.focusError();
    }
    this.busy.set(true);
    try {
      // Checked above: nothing is missing.
      const values = Object.fromEntries(this.changes()) as Omit<GoalCreateRequest, 'id'>;
      this.ref.close(
        'goal' in this.data
          ? await this.goals.update(this.data.goal.id, values)
          : await this.goals.create(this.data.householdId, { id: this.id, ...values }),
      );
    } catch (error) {
      this.failed(error);
    } finally {
      this.busy.set(false);
    }
  }

  /** What is missing; the amount field checks itself. */
  private check(): Partial<Record<Field, Message>> {
    const { name, accountId, dueDate, repeatRule } = this.form();
    return {
      name: nameError(name, this.nameMax) ?? undefined,
      accountId: this.hasAccount && !accountId ? fieldMessage('IS_NOT_EMPTY') : undefined,
      dueDate: dueDate === undefined ? { key: 'goal.dateMissing', params: {} } : undefined,
      repeatRule: repeatRule
        ? undefined
        : { key: 'goal.everyInvalid', params: { max: MAX_REPEAT_EVERY } },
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
    this.focusError();
  }
}
