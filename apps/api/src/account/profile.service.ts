import {
  ErrorCode,
  type MeUser,
  type PreferencesResponse,
  notificationPreferences,
} from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuthService } from '../auth/auth.service.js';
import { requireUser } from '../auth/sign-in/lock-user.js';
import { ApiException } from '../http/api-exception.js';
import { UserPreferences } from '../identity/user-preferences.entity.js';
import type { PreferencesUpdateRequestDto, ProfileUpdateRequestDto } from './dto/account.dto.js';
import { storePageViews, viewsOfHouseholds } from './page-views.js';

/** The user's own display name and preferences (S15, S16, S19, B17, B23); never another user's. */
@Injectable()
export class ProfileService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auth: AuthService,
  ) {}

  /**
   * The preferences as `GET /api/auth/me` reports them (same fallback for the active household), and
   * the notification settings and the visible sections with the default for whatever the user did
   * not choose. The sections are those of the households the user is in now, and of no other.
   */
  async preferences(userId: string): Promise<PreferencesResponse> {
    const me = await this.auth.me(userId);
    const [row] = (await this.dataSource.query(
      'SELECT notifications, page_views FROM user_preferences WHERE user_id = $1',
      [userId],
    )) as { notifications: unknown; page_views: unknown }[];
    return {
      activeHouseholdId: me.activeHouseholdId,
      ...me.preferences,
      notifications: notificationPreferences(row?.notifications),
      pageViews: viewsOfHouseholds(
        row?.page_views,
        me.households.map(({ id }) => id),
      ),
    };
  }

  /**
   * Changes the given preferences. A household the user is not a member of – another user's or an
   * unknown one – answers 404 NOT_FOUND and changes nothing, as the active one and in the views.
   * Notification settings are merged per key and views per section: only what was sent is stored, so
   * the defaults still apply to the others.
   */
  async updatePreferences(
    userId: string,
    dto: PreferencesUpdateRequestDto,
  ): Promise<PreferencesResponse> {
    const views = new Map([...(dto.pageViews ?? [])].map(([id, view]) => [id.toLowerCase(), view]));
    const active = dto.activeHouseholdId?.toLowerCase();
    const households = [...new Set([...views.keys(), ...(active === undefined ? [] : [active])])];
    await this.dataSource.transaction(async (manager) => {
      if (households.length > 0) {
        // Before the preferences, as whoever ends a membership: the other way round both would wait.
        await manager.query(
          'SELECT 1 FROM household WHERE id = ANY($1::uuid[]) ORDER BY id FOR KEY SHARE',
          [households],
        );
      }
      await requireUser(userId, manager);
      if (households.length > 0) {
        const member = (await manager.query(
          'SELECT 1 FROM household_member WHERE household_id = ANY($1::uuid[]) AND user_id = $2',
          [households, userId],
        )) as unknown[];
        if (member.length < households.length) throw new ApiException(404, ErrorCode.NOT_FOUND);
      }
      const changes: Partial<UserPreferences> = {};
      if (dto.activeHouseholdId !== undefined) changes.activeHouseholdId = dto.activeHouseholdId;
      if (dto.theme !== undefined) changes.theme = dto.theme;
      if (dto.accent !== undefined) changes.accent = dto.accent;
      if (dto.palette !== undefined) changes.palette = dto.palette;
      if (dto.language !== undefined) changes.languageCode = dto.language;
      const notifications = dto.notifications === undefined ? {} : { ...dto.notifications };
      const nothing = [changes, notifications].every((part) => Object.keys(part).length === 0);
      if (nothing && views.size === 0) return;
      // Every account has its row; this only guards against one created without it.
      await manager.query(
        'INSERT INTO user_preferences (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING',
        [userId],
      );
      if (Object.keys(changes).length > 0) {
        await manager.getRepository(UserPreferences).update({ userId }, changes);
      }
      if (Object.keys(notifications).length > 0) {
        // `||` replaces the keys sent and keeps the others; the DTO allowed only known keys.
        await manager.query(
          `UPDATE user_preferences SET notifications = notifications || $2::jsonb, updated_at = now()
            WHERE user_id = $1`,
          [userId, JSON.stringify(notifications)],
        );
      }
      if (views.size > 0) await storePageViews(manager, userId, views);
    });
    return this.preferences(userId);
  }

  /** Changes the display name; returns the user as in `GET /api/auth/me`. */
  async updateProfile(userId: string, dto: ProfileUpdateRequestDto): Promise<MeUser> {
    await this.dataSource.query('UPDATE app_user SET name = $2 WHERE id = $1', [userId, dto.name]);
    return (await this.auth.me(userId)).user;
  }
}
