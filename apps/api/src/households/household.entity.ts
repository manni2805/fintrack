import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * A household, the tenant of all business data (data model: household). This slice creates only
 * the private household of the instance admin.
 */
@Entity({ name: 'household' })
export class Household {
  @PrimaryColumn('uuid')
  id!: string;

  /** Null for the untouched private household; the client renders a translated name. */
  @Column('text', { nullable: true })
  name!: string | null;

  @Column('boolean')
  isPrivate!: boolean;

  @Column('uuid', { nullable: true })
  createdBy!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
