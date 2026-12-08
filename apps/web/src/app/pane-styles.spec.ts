import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PnBanner, PnCard, PnIcon, PnList, PnListRow, PnTextField } from '@manni2805/pane';

// Pane components bring no CSS of their own since Pane 0.2.0 (Pane ADR 0013): the rules for their hosts and empty
// slots are the last section of components.css, which the test setup loads as angular.json does for the app.
@Component({
  selector: 'ft-pane-probe',
  imports: [PnBanner, PnCard, PnIcon, PnList, PnListRow, PnTextField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-card>Card</pn-card>
    <pn-list><pn-list-row title="Row" /></pn-list>
    <pn-banner title="Banner" />
    <pn-text-field label="Amount" suffix="€" />
    <pn-icon name="bell" />
  `,
})
class PaneProbe {}

describe('Pane styles', () => {
  const render = async () => {
    const fixture = TestBed.createComponent(PaneProbe);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  };

  it('adds no <style> element or style attribute for components that carried styles up to Pane 0.1 (ADR 0021)', async () => {
    const before = document.querySelectorAll('style').length;
    const element = await render();
    expect(document.querySelectorAll('style').length).toBe(before);
    // Static host styles (Pane 0.1: display: contents on pn-icon and others) were set with setAttribute.
    expect([...element.querySelectorAll(':scope > [style]')].map((node) => node.localName)).toEqual(
      [],
    );
  });

  it('gives Pane hosts their layout from components.css', async () => {
    const element = await render();
    const display = (selector: string) =>
      getComputedStyle(element.querySelector(selector)!).display;
    expect(display('pn-card')).toBe('block');
    expect(display('pn-list-row')).toBe('block');
    expect(display('pn-text-field')).toBe('block');
    expect(display('pn-icon')).toBe('contents');
  });
});
