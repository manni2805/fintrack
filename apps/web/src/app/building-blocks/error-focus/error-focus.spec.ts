import { Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { errorFocus } from './error-focus';

@Component({
  template: `
    <input [attr.aria-invalid]="invalid()" />
    <button type="submit" [disabled]="disabled()">Save</button>
    <button type="button" [disabled]="disabled()">End</button>
  `,
})
class Form {
  readonly invalid = signal(false);
  readonly disabled = signal(false);
  readonly focusError = errorFocus();
}

describe('errorFocus', () => {
  let fixture: ComponentFixture<Form>;
  const find = (selector: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(selector)!;
  const submit = () => find('[type="submit"]');

  beforeEach(async () => {
    fixture = TestBed.createComponent(Form);
    document.body.append(fixture.nativeElement as HTMLElement);
    await fixture.whenStable();
  });
  afterEach(() => (fixture.nativeElement as HTMLElement).remove());

  it('goes to the first field with an error', async () => {
    fixture.componentInstance.invalid.set(true);
    fixture.componentInstance.focusError();
    await fixture.whenStable();
    expect(document.activeElement).toBe(find('input'));
  });

  it('goes to the submit button without one', async () => {
    fixture.componentInstance.focusError();
    await fixture.whenStable();
    expect(document.activeElement).toBe(submit());
  });

  // A button that shows its loading state keeps it for a moment after the answer, and is disabled.
  describe('while the button is still disabled', () => {
    beforeEach(async () => {
      fixture.componentInstance.disabled.set(true);
      fixture.componentInstance.focusError();
      await fixture.whenStable();
      expect(document.activeElement).toBe(document.body);
    });
    const enable = async () => {
      fixture.componentInstance.disabled.set(false);
      await fixture.whenStable();
    };

    it('goes there as soon as it is enabled', async () => {
      await enable();
      expect(document.activeElement).toBe(submit());
    });

    it('leaves the focus where the user has put it meanwhile', async () => {
      find('input').focus();
      await enable();
      expect(document.activeElement).toBe(find('input'));
    });
  });

  it('goes to the given button, if that one has failed', async () => {
    const end = find('[type="button"]');
    fixture.componentInstance.invalid.set(true);
    fixture.componentInstance.disabled.set(true);
    fixture.componentInstance.focusError(end);
    await fixture.whenStable();
    fixture.componentInstance.disabled.set(false);
    await fixture.whenStable();
    expect(document.activeElement).toBe(end);
  });
});
