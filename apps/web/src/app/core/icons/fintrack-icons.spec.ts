import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { GOAL_ICONS } from '@fintrack/shared';
import { PN_ICON_PATHS, PN_ICONS, PnIcon } from '@manni2805/pane';
import { FINTRACK_ICONS, provideFinTrackIcons } from './fintrack-icons';

const paneIcons: Record<string, string> = PN_ICON_PATHS;
const resolves = (name: string) => name in FINTRACK_ICONS || name in paneIcons;

describe('FinTrack icons', () => {
  it('never shadow a Pane icon (app icons win on a name collision)', () => {
    expect(Object.keys(FINTRACK_ICONS).filter((name) => name in paneIcons)).toEqual([]);
  });

  it('do not contain the prototype-only flask icon', () => {
    expect(Object.keys(FINTRACK_ICONS)).not.toContain('flask');
  });

  it.each(Object.entries(FINTRACK_ICONS))('%s is SVG path data', (_, path) => {
    expect(path).toMatch(/^[Mm][MmLlHhVvCcSsQqTtAaZz0-9 .,-]+$/);
  });

  it.each(Object.keys(FINTRACK_ICONS))('%s has a kebab-case name', (name) => {
    expect(name).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  it('have a drawing for every icon of a savings goal (data model: goal.icon → GOAL_ICONS)', () => {
    expect(GOAL_ICONS.filter((name) => !resolves(name))).toEqual([]);
  });

  it.each([
    ['globe', 'A01 language switch'],
    ['check', 'A02 password rules'],
    ['trophy', 'B08 goal reached'],
    ['wifi-off', 'states: not available offline'],
    ['bell', 'notifications in every header'],
    ['plus', '"+" in the header'],
    ['more', '"…" More actions'],
    ['sliders', 'S30 administration'],
    ['server', 'S34 status'],
    ['user-plus', 'S30 sign-up'],
  ])('resolve %s, named by the specification (%s)', (name) => {
    expect(resolves(name)).toBe(true);
  });

  describe('provideFinTrackIcons', () => {
    @Component({
      selector: 'ft-icon-probe',
      imports: [PnIcon],
      changeDetection: ChangeDetectionStrategy.OnPush,
      template: '<pn-icon [name]="name()" />',
    })
    class IconProbe {
      readonly name = input.required<string>();
    }

    const render = (name: string) => {
      TestBed.configureTestingModule({ providers: [provideFinTrackIcons()] });
      const fixture = TestBed.createComponent(IconProbe);
      fixture.componentRef.setInput('name', name);
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).querySelector('svg path')?.getAttribute('d');
    };

    it('registers the icons with Pane through PN_ICONS', () => {
      TestBed.configureTestingModule({ providers: [provideFinTrackIcons()] });
      expect(TestBed.inject(PN_ICONS)).toEqual([FINTRACK_ICONS]);
    });

    it('lets pn-icon draw a FinTrack icon', () => {
      expect(render('piggy-bank')).toBe(FINTRACK_ICONS['piggy-bank']);
    });

    it("keeps Pane's own icons", () => {
      expect(render('bell')).toBe(paneIcons['bell']);
    });
  });
});
