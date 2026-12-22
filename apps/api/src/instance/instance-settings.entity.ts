import { Column, Entity, PrimaryColumn } from 'typeorm';
import type { RegistrationMode } from '../config/app-config.js';

/** The single row of instance-wide settings (ADR 0010, data model: instance_settings). */
@Entity({ name: 'instance_settings' })
export class InstanceSettings {
  /** Always 1. */
  @PrimaryColumn('smallint')
  id!: number;

  @Column('text')
  registrationMode!: RegistrationMode;

  @Column('timestamptz', { nullable: true })
  setupCompletedAt!: Date | null;

  /** The one administrator (ADR 0030); null only before the setup. Ask `isAdministrator()`. */
  @Column('uuid', { nullable: true })
  adminUserId!: string | null;

  @Column('boolean')
  householdInviteSignup!: boolean;

  @Column('timestamptz')
  updatedAt!: Date;

  @Column('uuid', { nullable: true })
  updatedBy!: string | null;
}
