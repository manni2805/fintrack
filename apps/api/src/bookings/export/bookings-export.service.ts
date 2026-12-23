import {
  EXPORT_MAX_BOOKINGS,
  type BookingSource,
  type BookingType,
  ErrorCode,
  type ExportFormat,
  canPerform,
} from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, In } from 'typeorm';
import { Account } from '../../accounts/account.entity.js';
import { AuditService } from '../../audit/audit.service.js';
import { CLOCK, type Clock } from '../../common/clock.js';
import { Goal } from '../../goals/goal.entity.js';
import type { HouseholdContext } from '../../households/access/household-access.js';
import { Household } from '../../households/household.entity.js';
import { ApiException } from '../../http/api-exception.js';
import { AppUser } from '../../identity/app-user.entity.js';
import { UserPreferences } from '../../identity/user-preferences.entity.js';
import { mailLanguage } from '../../mail/mail-language.js';
import { distinctIds, filteredBookings } from '../booking-filter.js';
import { newestFirst } from '../booking-query.js';
import type { BookingExportQueryDto } from '../dto/booking-export.dto.js';
import { bookingsCsv } from './csv.js';
import { exportFileName } from './export-format.js';
import type { ExportDocument, ExportRow } from './export-table.js';
import type { ExclusiveSlot } from '../../common/exclusive-slot.js';
import { bookingsPdf } from './pdf.js';
import { PDF_RENDER_SLOT, inPdfSlot } from './pdf-slot.js';

/** A file to download. */
export interface ExportFile {
  body: Buffer;
  contentType: string;
  fileName: string;
}

const CONTENT_TYPE: Readonly<Record<ExportFormat, string>> = {
  csv: 'text/csv; charset=utf-8',
  pdf: 'application/pdf',
};

interface RawRow {
  booking_date: string;
  goal_name: string;
  account_name?: string;
  type: BookingType;
  amount_cents: string;
  note: string | null;
  source: BookingSource;
  created_by_name: string | null;
}

/**
 * The bookings of a household as CSV or PDF (B11, ADR 0004, ADR 0016): the same bookings the list
 * shows with the same filters, newest first. Exports are audited; bookings themselves are not.
 */
@Injectable()
export class BookingsExportService {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly audit: AuditService,
    @Inject(PDF_RENDER_SLOT) private readonly pdfSlot: ExclusiveSlot,
  ) {}

  async export(
    household: HouseholdContext,
    query: BookingExportQueryDto,
    acceptLanguage: string | undefined,
    signal?: AbortSignal,
  ): Promise<ExportFile> {
    const createdAt = this.clock.now();
    // One snapshot (REPEATABLE READ, as the overview): rows, names and count fit each other.
    // The file is built afterwards, so no connection waits for it.
    const document = await this.dataSource.transaction('REPEATABLE READ', (manager) =>
      this.read(manager, household, query, acceptLanguage, createdAt),
    );
    // Read first, then wait for the PDF slot: a waiting request holds no connection or transaction,
    // and a filter that fails answers at once. CSV needs no slot.
    const body =
      query.format === 'csv'
        ? bookingsCsv(document)
        : await inPdfSlot(this.pdfSlot, () => bookingsPdf(document, signal), signal);
    await this.audit.record({
      action: 'bookings.exported',
      actorUserId: household.userId,
      householdId: household.householdId,
      target: { type: 'household', id: household.householdId },
      // Never the filter or the content: the number of rows says enough.
      meta: { format: query.format, rows: document.rows.length },
    });
    return {
      body,
      contentType: CONTENT_TYPE[query.format],
      fileName: exportFileName(document.filter, query.format),
    };
  }

  private async read(
    manager: EntityManager,
    household: HouseholdContext,
    query: BookingExportQueryDto,
    acceptLanguage: string | undefined,
    createdAt: Date,
  ): Promise<ExportDocument> {
    const { householdId, userId, membership } = household;
    const bookings = await filteredBookings(manager, household, query);
    const count = await bookings.clone().getCount();
    if (count > EXPORT_MAX_BOOKINGS) {
      throw new ApiException(422, ErrorCode.EXPORT_TOO_LARGE, {
        limit: EXPORT_MAX_BOOKINGS,
        count,
      });
    }

    // The account column only for a member who may see the accounts; never read otherwise.
    const showAccount = canPerform(membership, 'accounts.read');
    const rowsQuery = newestFirst(bookings)
      .innerJoin(
        Goal,
        'goal',
        'goal.householdId = booking.householdId AND goal.id = booking.goalId',
      )
      .leftJoin(AppUser, 'creator', 'creator.id = booking.createdBy')
      .select('CAST(booking.bookingDate AS text)', 'booking_date')
      .addSelect('goal.name', 'goal_name')
      .addSelect('booking.type', 'type')
      .addSelect('CAST(booking.amountCents AS text)', 'amount_cents')
      .addSelect('booking.note', 'note')
      .addSelect('booking.source', 'source')
      .addSelect('creator.name', 'created_by_name');
    if (showAccount) {
      rowsQuery
        .innerJoin(
          Account,
          'account',
          'account.householdId = goal.householdId AND account.id = goal.accountId',
        )
        .addSelect('account.name', 'account_name');
    }
    const raw = await rowsQuery.getRawMany<RawRow>();
    const rows = raw.map((row): ExportRow => ({
      bookingDate: row.booking_date,
      goalName: row.goal_name,
      accountName: row.account_name ?? null,
      type: row.type,
      amountCents: Number(row.amount_cents),
      note: row.note,
      source: row.source,
      createdByName: row.created_by_name,
    }));

    const names = async (entity: typeof Goal | typeof Account, ids: string[]) =>
      ids.length === 0
        ? []
        : (
            await manager.find(entity, {
              where: { householdId, id: In(ids) },
              order: { name: 'ASC' },
            })
          ).map(({ name }) => name);
    const { name: householdName, timeZone } = await manager.findOneByOrFail(Household, {
      id: householdId,
    });
    const preferences = await manager.findOneBy(UserPreferences, { userId });
    return {
      // The rule of the mails (api.md → Language), unless the request names a language.
      language: query.lang ?? mailLanguage(preferences?.languageCode, acceptLanguage),
      showAccount,
      rows,
      householdName,
      createdAt,
      timeZone,
      filter: {
        years: query.year ?? [],
        months: query.month ?? [],
        accounts: await names(Account, distinctIds(query.accountId)),
        goals: await names(Goal, distinctIds(query.goalId)),
        rateCount: distinctIds(query.rateId).length,
        cycleNo: query.cycleNo ?? null,
        type: query.type ?? null,
      },
    };
  }
}
