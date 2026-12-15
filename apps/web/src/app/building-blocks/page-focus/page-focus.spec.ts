import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PageFocus } from './page-focus';

@Component({
  selector: 'ft-test-page',
  template: `
    <h1>Title</h1>
    <button>Undo</button>
    <div [attr.inert]="''"><button class="leaving">Gone</button></div>
  `,
})
class TestPage {
  readonly focus = inject(PageFocus);
}

describe('PageFocus', () => {
  async function render() {
    const fixture = TestBed.createComponent(TestPage);
    const root = fixture.nativeElement as HTMLElement;
    document.body.append(root);
    await fixture.whenStable();
    return {
      root,
      keep: async () => {
        fixture.componentInstance.focus.keep();
        await fixture.whenStable();
      },
    };
  }

  it('goes to the title of the page when nothing has the focus', async () => {
    const { root, keep } = await render();
    (document.activeElement as HTMLElement | null)?.blur();
    await keep();
    expect(document.activeElement).toBe(root.querySelector('h1'));
  });

  it('counts as lost on something that is leaving', async () => {
    const { root, keep } = await render();
    root.querySelector<HTMLElement>('.leaving')?.focus();
    await keep();
    expect(document.activeElement).toBe(root.querySelector('h1'));
  });

  it('stays where the user is', async () => {
    const { root, keep } = await render();
    root.querySelector('button')?.focus();
    await keep();
    expect(document.activeElement).toBe(root.querySelector('button'));
  });
});
