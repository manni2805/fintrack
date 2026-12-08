import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * A security event (ADR 0012, data model: audit_event). `meta` never holds passwords, tokens,
 * amounts, notes or e-mail addresses.
 */
@Entity({ name: 'audit_event' })
export class AuditEvent {
  @PrimaryColumn('uuid')
  id!: string;

  @Column('timestamptz')
  occurredAt!: Date;

  @Column('uuid', { nullable: true })
  actorUserId!: string | null;

  /** No foreign key: events outlive the household. */
  @Column('uuid', { nullable: true })
  householdId!: string | null;

  @Column('text')
  action!: string;

  @Column('text', { nullable: true })
  targetType!: string | null;

  @Column('uuid', { nullable: true })
  targetId!: string | null;

  @Column('jsonb', { default: {} })
  meta!: Record<string, unknown>;
}
