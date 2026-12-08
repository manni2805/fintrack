import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane';

/** Root component. For now a start page that proves the Transloco and Pane wiring. */
@Component({
  selector: 'ft-root',
  imports: [TranslocoDirective, PnButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {}
