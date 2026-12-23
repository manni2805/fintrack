import { signal } from '@angular/core';
import { ErrorCode } from '@fintrack/shared';
import { EmptyFields, emptyErrors } from '../../building-blocks/error-focus/empty-fields';
import { ApiError } from '../../core/api/api-error';
import {
  type Message,
  errorMessage,
  fieldMessages,
  limitMessage,
} from '../../core/api/error-message';

const CODE_MISSING: Message = { key: 'mfa.code.missing', params: {} };

/** The API needs a code and got none (`IS_STRING`, not counted as an attempt). */
const asksForCode = (error: unknown): boolean =>
  error instanceof ApiError && error.fieldErrors['code']?.code === 'IS_STRING';

/** A failure whose text the parent of a step decides itself. */
export class StepFailure extends Error {
  constructor(
    readonly text: Message,
    /** The code may be used up although the step has failed: the next try needs a new one. */
    readonly codeUsed = false,
  ) {
    super(text.key);
    this.name = 'StepFailure';
  }
}

/**
 * What a failed step shows: errors at the fields, one message above the buttons, or above the fields
 * that there were too many attempts (`MfaLimitedBanner`).
 */
export class StepErrors {
  readonly fields = signal<Record<string, Message>>({});
  readonly form = signal<Message | null>(null);
  /**
   * `429`, with the waiting time. For a code of the app the step adds that a recovery code may still
   * work. The API does not say which limit it was, and the one of the password or the address stops
   * recovery codes too.
   */
  readonly limited = signal<Message | null>(null);
  private readonly empty = new EmptyFields();

  /** `limitBanner`: the step shows `limited`. Without it a `429` is one of the messages in `form`. */
  constructor(private readonly limitBanner = false) {}

  clear(): void {
    this.empty.clear();
    this.fields.set({});
    this.form.set(null);
    this.limited.set(null);
  }

  /**
   * An empty password or code is not sent: the API would count it as a wrong one. What is `null` is
   * not asked for. `true`: nothing to send. Call `clear()` before.
   */
  proofMissing(password: string | null, code: string | null): boolean {
    const errors = password === null ? {} : emptyErrors({ currentPassword: password });
    if (code?.trim() === '') errors['code'] = CODE_MISSING;
    return this.empty.found(errors, (found) => this.fields.set(found));
  }

  /** As `proofMissing()` where only a code is asked for. */
  codeMissing(code: string): boolean {
    return this.proofMissing(null, code);
  }

  show(error: unknown): void {
    const fields = fieldMessages(error);
    if (Object.keys(fields).length > 0) {
      this.fields.set(asksForCode(error) ? { ...fields, code: CODE_MISSING } : fields);
    } else if (error instanceof StepFailure) {
      this.form.set(error.text);
    } else if (
      this.limitBanner &&
      error instanceof ApiError &&
      error.code === ErrorCode.RATE_LIMITED
    ) {
      this.limited.set(limitMessage(error));
    } else {
      this.form.set(errorMessage(error));
    }
  }
}
