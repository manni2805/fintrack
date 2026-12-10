import { Column, Entity, PrimaryColumn } from 'typeorm';

export type HouseholdRole = 'admin' | 'member';

/** Membership of a user in a household with role and permission (data model: household_member). */
@Entity({ name: 'household_member' })
export class HouseholdMember {
  @PrimaryColumn('uuid')
  householdId!: string;

  @PrimaryColumn('uuid')
  userId!: string;

  @Column('text')
  role!: HouseholdRole;

  @Column('boolean', { default: false })
  canEdit!: boolean;

  @Column('timestamptz')
  joinedAt!: Date;
}
