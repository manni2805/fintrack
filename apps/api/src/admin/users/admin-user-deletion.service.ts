import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { withAccountLocked } from '../../account/account-lock.js';
import { AccountRemoval } from '../../account/account-removal.service.js';
import { assertExists, userNotFound } from './admin-user-errors.js';
import { assertSomebodyElse, requireAdministrator } from './administrator-change.js';
import { AdministratorProof, type ProvenRequest } from './administrator-proof.service.js';

/**
 * Deletes the account of somebody else (S32, ADR 0030), with the same result as when they delete it
 * themselves (B26). It cannot be undone, so it needs a proof.
 */
@Injectable()
export class AdminUserDeletionService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly proof: AdministratorProof,
    private readonly removal: AccountRemoval,
  ) {}

  async delete(request: ProvenRequest): Promise<void> {
    const { userId, admin, ip } = request;
    assertSomebodyElse(admin, userId);
    await assertExists(userId, this.dataSource.manager);
    await this.proof.require('deletion', request, (confirm) =>
      withAccountLocked(
        this.dataSource,
        { userId, involved: [admin.userId] },
        async (manager, users) => {
          await requireAdministrator(admin, manager);
          if (!users.has(userId)) throw userNotFound();
          const refused = await confirm(manager);
          if (refused === null) {
            await this.removal.removeIn(userId, { ip, actorUserId: admin.userId }, manager);
          }
          return refused;
        },
      ),
    );
  }
}
