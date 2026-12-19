import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * The holder of exemption years: one person (single assessment) or a couple (joint), once per set of
 * persons in a household (data model: exemption_holder). Created by the service when a year needs
 * it; the assessment is derived from `partnerPersonId`.
 */
@Entity({ name: 'exemption_holder' })
export class ExemptionHolder {
  /** Created by the server (UUID v7). */
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid')
  householdId!: string;

  @Column('uuid')
  personId!: string;

  /** Set for a couple (joint assessment). */
  @Column('uuid', { nullable: true })
  partnerPersonId!: string | null;

  @Column('uuid', { nullable: true })
  createdBy!: string | null;

  @Column('timestamptz')
  createdAt!: Date;
}
