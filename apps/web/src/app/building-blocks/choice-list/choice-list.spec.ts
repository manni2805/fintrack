import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ChoiceList, type ChoiceOption } from './choice-list';

type Size = 'small' | 'medium' | 'large';

@Component({
  imports: [ChoiceList],
  template: `<ft-choice-list
      label="Size"
      describedBy="hint"
      [options]="options()"
      [value]="value()"
      [disabled]="disabled()"
      (valueChange)="choose($event)"
    />
    <ft-choice-list label="Other" [options]="options()" value="large" />
    <p id="hint">Hint</p>`,
})
class Host {
  readonly options = signal<ChoiceOption<Size>[]>([
    { value: 'small', label: 'Small', text: 'Fits in a pocket.' },
    { value: 'medium', label: 'Medium', text: 'Fits in a bag.' },
    { value: 'large', label: 'Large' },
  ]);
  readonly value = signal<Size>('small');
  readonly disabled = signal(false);
  readonly refuses = signal(false);
  readonly chosen: Size[] = [];

  choose(value: Size): void {
    this.chosen.push(value);
    if (!this.refuses()) this.value.set(value);
  }
}

describe('ChoiceList', () => {
  const render = async () => {
    const fixture = TestBed.createComponent(Host);
    // Focus and the groups of radios need the document.
    document.body.append(fixture.nativeElement);
    await fixture.whenStable();
    const [list, other] = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
      'ft-choice-list',
    );
    const radios = (root = list!) => [...root.querySelectorAll<HTMLInputElement>('input')];
    return {
      fixture,
      host: fixture.componentInstance,
      group: list!.querySelector<HTMLElement>('[role="radiogroup"]')!,
      other: other!,
      radios,
      rows: () => [...list!.querySelectorAll<HTMLElement>('pn-list-row')],
      checked: () => radios().map(({ checked }) => checked),
      selected: () =>
        [...list!.querySelectorAll('.pn-row')].map((row) =>
          row.classList.contains('pn-row-selected'),
        ),
    };
  };

  it('is a group with its label as visible header and as name', async () => {
    const { group } = await render();
    expect(group.getAttribute('aria-label')).toBe('Size');
    expect(group.getAttribute('aria-describedby')).toBe('hint');
    expect(group.querySelector('.pn-list-head')?.textContent).toBe('Size');
  });

  it('shows one row per option, with the explanation where there is one', async () => {
    const { rows } = await render();
    const part = (name: string) =>
      rows().map((row) => row.querySelector(`.pn-row-${name}`)?.textContent.trim());
    expect(part('title')).toEqual(['Small', 'Medium', 'Large']);
    expect(part('sub')).toEqual(['Fits in a pocket.', 'Fits in a bag.', '']);
  });

  it('marks the chosen row, with a tick that is not spoken', async () => {
    const { rows, selected, checked } = await render();
    expect(selected()).toEqual([true, false, false]);
    expect(checked()).toEqual([true, false, false]);
    const ticks = rows().map((row) => row.querySelector('pn-icon svg'));
    expect(ticks.map((tick) => tick !== null)).toEqual([true, false, false]);
    expect(ticks[0]?.getAttribute('aria-hidden')).toBe('true');
  });

  it('is made of native radios of one name, and no row is a button', async () => {
    const { group, other, radios } = await render();
    const names = new Set(radios().map(({ name }) => name));
    expect(radios().map(({ type }) => type)).toEqual(['radio', 'radio', 'radio']);
    expect(names.size).toBe(1);
    // A second list is a group of its own.
    expect(names).not.toContain(radios(other)[0]!.name);
    expect(group.querySelector('button')).toBeNull();
  });

  it('names a radio after its option and describes it with the explanation', async () => {
    const { group, radios } = await render();
    expect(radios().map(({ labels }) => labels?.[0]?.textContent.trim())).toEqual([
      'Small',
      'Medium',
      'Large',
    ]);
    const described = radios().map((radio) => radio.getAttribute('aria-describedby'));
    expect(group.querySelector(`#${described[0]}`)?.textContent).toBe('Fits in a pocket.');
    expect(described[2]).toBeNull();
  });

  it('tells which option was chosen', async () => {
    const { fixture, host, radios, checked, selected } = await render();
    radios()[1]!.labels![0]!.click();
    await fixture.whenStable();
    expect(host.chosen).toEqual(['medium']);
    expect(checked()).toEqual([false, true, false]);
    expect(selected()).toEqual([false, true, false]);
  });

  it('goes back to the old option when the new one is refused', async () => {
    const { fixture, host, radios, checked, selected } = await render();
    host.refuses.set(true);
    for (const attempt of [1, 2]) {
      radios()[1]!.click();
      await fixture.whenStable();
      expect(host.chosen).toHaveLength(attempt);
      expect(checked()).toEqual([true, false, false]);
      expect(selected()).toEqual([true, false, false]);
    }
  });

  it('goes back when the new option is taken first and refused later', async () => {
    const { fixture, host, radios, checked, selected } = await render();
    radios()[1]!.click();
    await fixture.whenStable();
    host.value.set('small');
    await fixture.whenStable();
    expect(checked()).toEqual([true, false, false]);
    expect(selected()).toEqual([true, false, false]);
  });

  it('is disabled as a whole, visibly and natively', async () => {
    const { fixture, host, group, radios, rows } = await render();
    host.disabled.set(true);
    await fixture.whenStable();
    expect(group.getAttribute('aria-disabled')).toBe('true');
    expect(radios().every(({ disabled }) => disabled)).toBe(true);
    expect(rows().every((row) => row.classList.contains('pn-row-item-disabled'))).toBe(true);
  });
});
