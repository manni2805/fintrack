import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** What the texts of the administration quote from the server, word for word. */
const CODES = ['docker compose up -d', 'TRUSTED_PROXIES', '.env'];
const PARTS = new RegExp(`(${CODES.map((code) => code.replace('.', '\\.')).join('|')})`);

/**
 * A text with names of variables, files and commands in it: they are set in the monospace font, never
 * break in the middle, and a translation of the browser leaves them alone.
 */
@Component({
  selector: 'ft-code-text',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // With [textContent], as the template would put a space around each part.
  template: `
    @for (part of parts(); track $index) {
      @if (isCode(part)) {
        <code class="ft-code" translate="no" [textContent]="part"></code>
      } @else {
        <span [textContent]="part"></span>
      }
    }
  `,
})
export class CodeText {
  readonly text = input.required<string>();

  protected readonly parts = computed(() => this.text().split(PARTS));
  protected readonly isCode = (part: string): boolean => CODES.includes(part);
}
