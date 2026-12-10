import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * Account settings of a user (data model: user_preferences). The JSON columns keep their database
 * defaults until the preferences API arrives.
 */
@Entity({ name: 'user_preferences' })
export class UserPreferences {
  @PrimaryColumn('uuid')
  userId!: string;

  /** Never used for authorisation; only the household the app opens first. */
  @Column('uuid', { nullable: true })
  activeHouseholdId!: string | null;

  @Column('text', { default: 'system' })
  theme!: string;

  @Column('text', { default: 'petrol' })
  accent!: string;

  @Column('text', { default: 'standard' })
  palette!: string;

  /** `de` or `en`; null until chosen (the device language applies). */
  @Column('text', { nullable: true })
  languageCode!: string | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
