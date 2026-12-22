import { ChangeDetectionStrategy, Component, computed, inject, input, model } from '@angular/core';
import type { AdminLogEntry } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSheetComponent } from '@manni2805/pane/sheet';
import { FormatService } from '../../core/format/format.service';
import { type LogPerson, accountOf, doneBy, eventOf } from './log-events';

/** A line of B37: the key of its label below `admin.log.entry`, and its value. */
interface Line {
  label: string;
  /** A text as it is. */
  text?: string;
  /** Or the key of one below `admin.log`. */
  key?: string;
  /** An address: nothing a browser may translate. */
  address?: string;
  /** The identifier of the action, in the parts between which it may break. */
  identifier?: string[];
}

const personLine = (label: string, person: LogPerson | null): Line[] => {
  if (!person) return [];
  return ['name' in person ? { label, text: person.name } : { label, key: `who.${person.key}` }];
};

/**
 * B37 · Log entry: everything the log knows about one event (ADR 0030). It shows the entry S35 has
 * loaded, without a request, and only to read: no buttons, closed by X, swipe or a tap outside.
 */
@Component({
  selector: 'ft-log-entry-sheet',
  imports: [PnList, PnListRow, PnSheetComponent, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @let title = event().title;
      <pn-sheet
        [title]="title ? t('admin.log.event.' + title) : entry().action"
        [open]="open()"
        (closed)="open.set(false)"
      >
        <pn-list>
          @for (line of lines(); track line.label) {
            <pn-list-row class="ft-long-value-row">
              <span pnTitle class="ft-row-title-wrap ft-long-name">{{
                t('admin.log.entry.' + line.label)
              }}</span>
              @if (line.identifier; as parts) {
                <span pnValue class="ft-log-identifier t-footnote" translate="no">
                  @for (part of parts; track $index) {
                    <span [textContent]="part"></span>
                    @if (!$last) {
                      <wbr />
                    }
                  }
                </span>
              } @else if (line.address) {
                <span pnValue translate="no">{{ line.address }}</span>
              } @else {
                <span pnValue class="ft-long-name">{{
                  line.key ? t('admin.log.' + line.key) : line.text
                }}</span>
              }
            </pn-list-row>
          }
        </pn-list>
      </pn-sheet>
    </ng-container>
  `,
})
export class LogEntrySheet {
  readonly open = model(false);
  readonly entry = input.required<AdminLogEntry>();

  private readonly format = inject(FormatService);
  protected readonly event = computed(() => eventOf(this.entry().action));
  protected readonly lines = computed<Line[]>(() => {
    const entry = this.entry();
    const mode = entry.changes?.registrationMode;
    const invitations = entry.changes?.householdInviteSignup;
    return [
      { label: 'time', text: this.format.relativeMoment(entry.occurredAt) },
      ...personLine('account', accountOf(entry)),
      ...personLine('doneBy', doneBy(entry)),
      ...(mode
        ? [
            { label: 'before', key: `mode.${mode.from}` },
            { label: 'now', key: `mode.${mode.to}` },
          ]
        : []),
      ...(invitations
        ? [
            {
              label: 'householdInvitations',
              key: `newAccounts.${invitations.to ? 'allowed' : 'notAllowed'}`,
            },
          ]
        : []),
      ...(entry.ip === null ? [] : [{ label: 'ip', address: entry.ip }]),
      { label: 'identifier', identifier: entry.action.split(/(?<=\.)/) },
    ];
  });
}
