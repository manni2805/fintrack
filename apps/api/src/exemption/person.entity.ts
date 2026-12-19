import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * A person of the tax exemption (data model: person; ADR 0002), always in the private household of
 * the managing user. Always read and write it with its `householdId` (ADR 0011).
 */
@Entity({ name: 'person' })
export class Person {
  /** A UUID v7 created on the device (ADR 0017); the server's for the user's own person. */
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid')
  householdId!: string;

  /** The app user this person is: only the user's own person in the first version (ADR 0027). */
  @Column('uuid', { nullable: true })
  userId!: string | null;

  /** Null for a person with `userId`: it shows the account's name, which is not copied. */
  @Column('text', { nullable: true })
  displayName!: string | null;

  /** Who sent the `POST`; tells a repeated request from a reused id. Never in a response. */
  @Column('uuid', { nullable: true })
  createdBy!: string | null;

  @Column('timestamptz')
  createdAt!: Date;
}
