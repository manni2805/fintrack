import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * A device that gets Web Push (data model: push_subscription, ADR 0031). It lives as long as the
 * session it was made in. The endpoint and the keys never leave the API again, not even to their
 * user, and never reach the log.
 */
@Entity({ name: 'push_subscription' })
export class PushSubscription {
  /** Server-generated UUID v7; a new one each time a device registers. */
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid')
  userId!: string;

  /** The session of the device (`fk_push_subscription_session_id`, `ON DELETE CASCADE`). */
  @Column('uuid')
  sessionId!: string;

  /** The address at the push service of the browser (`isPushEndpoint`). */
  @Column('text')
  endpoint!: string;

  /** The public key of the browser, base64url. */
  @Column('text')
  p256dh!: string;

  /** Its authentication secret, base64url. */
  @Column('text')
  auth!: string;

  @Column('timestamptz')
  createdAt!: Date;
}
