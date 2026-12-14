import { signal } from '@angular/core';
import { ErrorCode } from '@fintrack/shared';
import { ApiError } from '../../core/api/api-error';
import { type Message, errorMessage, fieldMessages } from '../../core/api/error-message';

/** What a failed step shows: errors at the fields, or one message above the buttons. */
export class StepErrors {
  readonly fields = signal<Record<string, Message>>({});
  readonly form = signal<Message | null>(null);
  /**
   * `429`: for a code of the app the step adds that a recovery code may still work. The API does not
   * say which limit it was, and the one of the password or the address stops recovery codes too.
   */
  readonly limited = signal(false);

  clear(): void {
    this.fields.set({});
    this.form.set(null);
    this.limited.set(false);
  }

  /** An empty code is not sent: the API would count it as a wrong one. `true`: nothing to send. */
  codeMissing(code: string): boolean {
    if (code.trim() !== '') return false;
    this.fields.set({ code: { key: 'mfa.code.missing', params: {} } });
    return true;
  }

  show(error: unknown): void {
    const fields = fieldMessages(error);
    if (Object.keys(fields).length > 0) {
      this.fields.set(fields);
    } else {
      this.form.set(errorMessage(error));
      this.limited.set(error instanceof ApiError && error.code === ErrorCode.RATE_LIMITED);
    }
  }
}
