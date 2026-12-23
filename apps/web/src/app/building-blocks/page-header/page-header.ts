import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  booleanAttribute,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnIconButton } from '@manni2805/pane/icon-button';
import { PnNavBar } from '@manni2805/pane/nav-bar';
import { PnTooltip } from '@manni2805/pane/tooltip';
import { WideLayout } from '../../core/layout/wide-layout';
import { UnsavedInput } from '../../core/routing/unsaved-input';
import { SHOWS_UPDATES } from '../../core/update/app-update';
import { UpdateBanner } from '../update-banner/update-banner';

/** Scroll distance after which a tab root shows its compact bar (the large title is gone by then). */
const LARGE_THRESHOLD = 44;
/** Scroll distance after which a sub-page's bar gets its glass surface (Pane NavBar docs). */
const SUB_THRESHOLD = 24;

/**
 * The header of a page (`_foundations.md` → Navigation), built from `pn-nav-bar` as in the
 * reference prototype. Pane leaves the scroll behaviour and the bar's place to the app.
 *
 * - **Tab root** (`large`): the large title (`h1`) on the page background, without a bar surface;
 *   after 44 px of scrolling a sticky compact bar with the same title fades in over the content.
 *   It repeats the title without being a heading and is hidden and inert until then. Content marked
 *   `pnTrailing` sits at the height of the large title and scrolls away with it, content marked
 *   `pnSubtitle` (the household link) below it.
 * - **Sub-page**: one sticky compact bar with Back (unless `back` is false) and the title as `h1`;
 *   at the top without a bar surface, the glass surface comes after 24 px of scrolling. Content
 *   marked `pnTrailing` (the page's `pn-icon-group`) goes to the right of the bar.
 *
 * A page that the sidebar opens directly (`inSidebar`: S13, S15, S16) is both: from 840 px, where
 * the sidebar is, the start of the navigation and therefore a tab root without Back; below, where
 * "More" opens it, a sub-page.
 *
 * Below it the pages of the signed-in frame say that a new version is ready (`ft-update-banner`).
 *
 * Below 840 px the bars reach the screen edges; from 840 px Pane draws the compact bar as a
 * floating capsule over the content column. The host is `display: contents`, so the sticky bars
 * stay at the top for the whole page.
 */
@Component({
  selector: 'ft-page-header',
  imports: [NgTemplateOutlet, PnIconButton, PnNavBar, PnTooltip, TranslocoDirective, UpdateBanner],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- Once: the two bars below cannot each have the slot, content is projected into one place. -->
    <ng-template #trailing><ng-content select="[pnTrailing]" /></ng-template>
    @if (root()) {
      <div
        class="ft-bar ft-bar-overlay"
        [class.ft-bar-hidden]="!scrolled()"
        [attr.aria-hidden]="scrolled() ? null : 'true'"
        [inert]="!scrolled()"
      >
        <pn-nav-bar mode="inline" [heading]="false" [title]="title()" />
      </div>
      <div class="ft-bar-large">
        <pn-nav-bar mode="large" [title]="title()">
          <ng-container ngProjectAs="[pnSubtitle]"
            ><ng-content select="[pnSubtitle]"
          /></ng-container>
          <ng-container ngProjectAs="[pnTrailing]" [ngTemplateOutlet]="trailing" />
        </pn-nav-bar>
      </div>
    } @else {
      <div class="ft-bar" [class.ft-bar-flat]="!scrolled()">
        <pn-nav-bar mode="inline" [title]="title()" *transloco="let t">
          @if (back()) {
            <pn-tooltip pnLeading side="bottom" [label]="t('common.back')">
              <button
                pnIconButton
                icon="chevron-left"
                [label]="t('common.back')"
                (click)="navigate.emit()"
              ></button>
            </pn-tooltip>
          }
          <ng-container ngProjectAs="[pnTrailing]" [ngTemplateOutlet]="trailing" />
        </pn-nav-bar>
      </div>
    }
    @if (showsUpdates) {
      <ft-update-banner [unsaved]="unsaved()" />
    }
  `,
})
export class PageHeader {
  readonly title = input.required<string>();
  /** A tab root with the large title; otherwise a sub-page with the compact bar. */
  readonly large = input(false, { transform: booleanAttribute });
  /** An entry of the sidebar: from 840 px like `large`, below a sub-page. */
  readonly inSidebar = input(false, { transform: booleanAttribute });
  /** Shows the Back button on a sub-page. */
  readonly back = input(true, { transform: booleanAttribute });
  /** The page has input that is not saved: nothing may reload the page or leave it by itself. */
  readonly unsaved = input(false);
  readonly navigate = output();

  protected readonly showsUpdates = inject(SHOWS_UPDATES, { optional: true }) ?? false;

  private readonly wide = inject(WideLayout).wide;
  protected readonly root = computed(() => this.large() || (this.inSidebar() && this.wide()));
  private readonly scrollY = signal(0);
  protected readonly scrolled = computed(
    () => this.scrollY() > (this.root() ? LARGE_THRESHOLD : SUB_THRESHOLD),
  );

  constructor() {
    inject(UnsavedInput).watch(this.unsaved);
    const read = () => this.scrollY.set(window.scrollY);
    read();
    window.addEventListener('scroll', read, { passive: true });
    inject(DestroyRef).onDestroy(() => window.removeEventListener('scroll', read));
  }
}
