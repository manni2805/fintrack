import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * The app mark in the sidebar head. FinTrack has no mark of its own yet, so it shows the Pane mark,
 * as the Pane brand book asks ("Logo and app icon": the default for apps without their own mark).
 * The geometry is taken from Pane's `assets/brand/pane-mark.svg` (Apache-2.0); the colour is the
 * `accent` token instead of the file's fixed petrol, so the mark follows the chosen accent and its
 * dark variant. The published package does not ship the mark (Pane candidate).
 *
 * The mark names the app for screen readers (`label`); the visible name next to it is hidden from
 * them, and the narrow rail shows only the first element of the head – the mark.
 */
@Component({
  selector: 'ft-app-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg class="ft-app-mark" viewBox="6 6 52 52" role="img" [attr.aria-label]="label()">
      <rect class="ft-app-mark-back" x="6" y="6" width="38" height="38" rx="12" />
      <rect class="ft-app-mark-front" x="20" y="20" width="38" height="38" rx="12" />
      <path class="ft-app-mark-rim" d="M21 33V32A11 11 0 0 1 32 21H46A11 11 0 0 1 57 32V33" />
    </svg>
  `,
})
export class AppMark {
  readonly label = input.required<string>();
}
