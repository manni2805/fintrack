import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { RecordContext } from '../households/access/record-access.js';
import type { RateDto } from './dto/rate.dto.js';
import { rateDto, readRates } from './rate-query.js';

/**
 * The savings rates of the goals (S03, B06, B07). The guards have resolved the membership; the
 * rates need `rates.read` or `rates.write` and the goal visible (ADR 0011). Rates are not in the
 * audit log, which is for security events.
 */
@Injectable()
export class RatesService {
  constructor(private readonly dataSource: DataSource) {}

  /** The rates of a goal: the active ones first, then the ended ones, each by when they were made. */
  async list({ householdId, recordId }: RecordContext): Promise<RateDto[]> {
    const rates = await readRates(this.dataSource.manager, householdId, { goalId: recordId });
    return rates.map(rateDto);
  }
}
