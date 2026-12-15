import { ErrorCode, type MeUser, type PreferencesResponse } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import { requireUser } from '../auth/sign-in/lock-user.js';
import { ApiException } from '../http/api-exception.js';
import { UserPreferences } from '../identity/user-preferences.entity.js';
import type { PreferencesUpdateRequestDto, ProfileUpdateRequestDto } from './dto/account.dto.js';

/** The user's own display name and preferences (S15, S16, B17); never another user's. */
@Injectable()
export class ProfileService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auth: AuthService,
  ) {}

  /** The preferences as `GET /api/auth/me` reports them (same fallback for the active household). */
  async preferences(userId: string): Promise<PreferencesResponse> {
    const me = await this.auth.me(userId);
    return { activeHouseholdId: me.activeHouseholdId, ...me.preferences };
  }

  /**
   * Changes the given preferences. An active household the user is not a member of – another
   * user's or an unknown one – answers 404 NOT_FOUND and changes nothing.
   */
  async updatePreferences(
    userId: string,
    dto: PreferencesUpdateRequestDto,
  ): Promise<PreferencesResponse> {
    await this.dataSource.transaction(async (manager) => {
      if (dto.activeHouseholdId !== undefined) {
        // Before the preferences, as whoever ends a membership: the other way round both would wait.
        await manager.query('SELECT 1 FROM household WHERE id = $1 FOR KEY SHARE', [
          dto.activeHouseholdId,
        ]);
      }
      await requireUser(userId, manager);
      if (dto.activeHouseholdId !== undefined) {
        const member = (await manager.query(
          'SELECT 1 FROM household_member WHERE household_id = $1 AND user_id = $2',
          [dto.activeHouseholdId, userId],
        )) as unknown[];
        if (member.length === 0) throw new ApiException(404, ErrorCode.NOT_FOUND);
      }
      const changes: Partial<UserPreferences> = {};
      if (dto.activeHouseholdId !== undefined) changes.activeHouseholdId = dto.activeHouseholdId;
      if (dto.theme !== undefined) changes.theme = dto.theme;
      if (dto.accent !== undefined) changes.accent = dto.accent;
      if (dto.palette !== undefined) changes.palette = dto.palette;
      if (dto.language !== undefined) changes.languageCode = dto.language;
      if (Object.keys(changes).length === 0) return;
      // Every account has its row; this only guards against one created without it.
      await manager.query(
        'INSERT INTO user_preferences (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING',
        [userId],
      );
      await manager.getRepository(UserPreferences).update({ userId }, changes);
    });
    return this.preferences(userId);
  }

  /** Changes the display name; returns the user as in `GET /api/auth/me`. */
  async updateProfile(userId: string, dto: ProfileUpdateRequestDto): Promise<MeUser> {
    await this.dataSource.query('UPDATE app_user SET name = $2 WHERE id = $1', [userId, dto.name]);
    return (await this.auth.me(userId)).user;
  }
}
