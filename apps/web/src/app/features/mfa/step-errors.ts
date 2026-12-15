import { signal } from '@angular/core';
import { ErrorCode } from '@fintrack/shared';
import { ApiError } from '../../core/api/api-error';
import { type Message, errorMessage, fieldMessages } from '../../core/api/error-message';

/**
 * How long a repeated "Enter the code." stays away before it comes back: long enough for a browser
 * to tell a screen reader that the live region was empty in between.
 */
const REPEAT_MS = 100;

const CODE_MISSING: Message = { key: 'mfa.code.missing', params: {} };

/** The API needs a code and got none (`IS_STRING`, not counted as an attempt). */
const asksForCode = (error: unknown): boolean =>
  error instanceof ApiError && error.fieldErrors['code']?.code === 'IS_STRING';

/** A failure whose text the parent of a step decides itself. */
export class StepFailure extends Error {
  constructor(readonly text: Message) {
    super(text.key);
    this.name = 'StepFailure';
  }
}

/** What a failed step shows: errors at the fields, or one message above the buttons. */
export class StepErrors {
  readonly fields = signal<Record<string, Message>>({});
  readonly form = signal<Message | null>(null);
  /**
   * `429`: for a code of the app the step adds that a recovery code may still work. The API does not
   * say which limit it was, and the one of the password or the address stops recovery codes too.
   */
  readonly limited = signal(false);
  private missingShown = false;
  private repeat: ReturnType<typeof setTimeout> | undefined;

  clear(): void {
    clearTimeout(this.repeat);
    this.fields.set({});
    this.form.set(null);
    this.limited.set(false);
  }

  /**
   * An empty code is not sent: the API would count it as a wrong one. `true`: nothing to send.
   * Call `clear()` before. The same error a second time is nothing new to a live region, so it
   * disappears for a moment and is announced again.
   */
  codeMissing(code: string): boolean {
    const missing = code.trim() === '';
    if (missing) {
      const show = () => this.fields.set({ code: CODE_MISSING });
      if (this.missingShown) this.repeat = setTimeout(show, REPEAT_MS);
      else show();
    }
    this.missingShown = missing;
    return missing;
  }

  show(error: unknown): void {
    const fields = fieldMessages(error);
    if (Object.keys(fields).length > 0) {
      this.fields.set(asksForCode(error) ? { ...fields, code: CODE_MISSING } : fields);
    } else if (error instanceof StepFailure) {
      this.form.set(error.text);
    } else {
      this.form.set(errorMessage(error));
      this.limited.set(error instanceof ApiError && error.code === ErrorCode.RATE_LIMITED);
    }
  }
}
