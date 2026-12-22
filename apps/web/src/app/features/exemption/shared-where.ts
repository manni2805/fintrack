import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import type { ExemptionHolderInfo, ExemptionHolderPerson } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import type { Message } from '../../core/api/error-message';
import { ExemptionSharesService } from '../../core/exemption/exemption-shares.service';
import { HouseholdsService } from '../../core/households/households.service';
import { LanguageService } from '../../i18n/language.service';

type Persons = readonly ExemptionHolderPerson[];

const samePersons = (a: Persons, b: Persons) =>
  a.length === b.length && a.every(({ id }) => b.some((person) => person.id === id));
const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/**
 * In B15: where a year can be seen after it has moved to other persons, if that is not where it can be
 * seen now. Shares belong to the holder (ADR 0011), so the year leaves those of its old one. It is only
 * a note: when the shares cannot be read, it is missing.
 */
@Component({
  selector: 'ft-shared-where',
  imports: [PnBanner, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @if (note(); as text) {
        <pn-banner tone="info">{{ t(text.key, text.params) }}</pn-banner>
      }
    </ng-container>
  `,
})
export class SharedWhere {
  /** The private household. */
  readonly householdId = input.required<string>();
  /** Whose year it is now. */
  readonly from = input.required<Persons>();
  /** Whose it will be; `null` while that is open. */
  readonly to = input.required<Persons | null>();

  private readonly service = inject(ExemptionSharesService);
  private readonly households = inject(HouseholdsService);
  private readonly language = inject(LanguageService);
  private readonly holders = signal<ExemptionHolderInfo[] | null>(null);
  /** The ids of the households by the id of the holder. */
  private readonly shares = signal<ReadonlyMap<string, string[]>>(new Map());

  /** The move, if there is one and any household it could be shared into. */
  private readonly move = computed(() => {
    const [from, to] = [this.from(), this.to()];
    const alone = this.households.households().every(({ isPrivate }) => isPrivate);
    return alone || !to || samePersons(from, to) ? null : { from, to };
  });

  protected readonly note = computed<Message | null>(() => {
    const move = this.move();
    const now = move && this.sharesOf(move.from);
    const then = move && this.sharesOf(move.to);
    if (!move || !now || !then || sameIds(now, then)) return null;
    const [person, partner] = move.to;
    const who = partner ? 'joint' : 'single';
    const params = { name: person?.name };
    if (then.length === 0) return { key: `exemption.assessment.notShared.${who}`, params };
    const names = this.households
      .households()
      .filter(({ id }) => then.includes(id))
      .map(({ name }) => name ?? '');
    const households = new Intl.ListFormat(this.language.lang()).format(names);
    return { key: `exemption.assessment.shared.${who}`, params: { ...params, households } };
  });

  constructor() {
    effect(() => {
      const move = this.move();
      if (move) untracked(() => void this.read([move.from, move.to]));
    });
  }

  private holderOf(persons: Persons): ExemptionHolderInfo | undefined {
    return this.holders()?.find((holder) => samePersons(holder.persons, persons));
  }

  /** `null` until they are known; persons who are no holder yet are shared nowhere. */
  private sharesOf(persons: Persons): string[] | null {
    if (!this.holders()) return null;
    const holder = this.holderOf(persons);
    return holder ? (this.shares().get(holder.id) ?? null) : [];
  }

  private async read(both: Persons[]): Promise<void> {
    try {
      if (!this.holders()) this.holders.set(await this.service.holders(this.householdId()));
      await Promise.all(
        both.map(async (persons) => {
          const holder = this.holderOf(persons);
          if (!holder || this.shares().has(holder.id)) return;
          const ids = await this.service.list(holder.id);
          this.shares.update((known) => new Map(known).set(holder.id, ids));
        }),
      );
    } catch {
      // Without them there is no note.
    }
  }
}
