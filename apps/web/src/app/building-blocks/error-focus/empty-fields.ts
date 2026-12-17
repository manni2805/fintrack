import { type Message, fieldMessage } from '../../core/api/error-message';

/**
 * How long a repeated error of an empty field stays away before it comes back: long enough for a
 * browser to tell a screen reader that the live region was empty in between.
 */
const REPEAT_MS = 100;

/** “Fill in this field.” for every field whose value is empty. */
export function emptyErrors(values: Record<string, string>): Record<string, Message> {
  const empty = Object.keys(values).filter((name) => values[name] === '');
  return Object.fromEntries(empty.map((name) => [name, fieldMessage('IS_NOT_EMPTY')]));
}

/**
 * The errors of empty fields that a form does not send, because the API would count an empty
 * password or code as a wrong one. The same error a second time is nothing new to a live region, so
 * it disappears for a moment and is announced again. Pane's text field has no live region (Pane
 * candidate): the form puts its error into a visually hidden `role="alert"` as well.
 */
export class EmptyFields {
  private shown = false;
  private repeat: ReturnType<typeof setTimeout> | undefined;

  /** Before every try, together with the errors on the screen. */
  clear(): void {
    clearTimeout(this.repeat);
  }

  /** `true`: there are errors, so nothing to send; `show` puts them on the screen. */
  found(errors: Record<string, Message>, show: (errors: Record<string, Message>) => void): boolean {
    const found = Object.keys(errors).length > 0;
    if (found && this.shown) this.repeat = setTimeout(() => show(errors), REPEAT_MS);
    else if (found) show(errors);
    this.shown = found;
    return found;
  }
}
