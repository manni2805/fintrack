import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideAppRouter } from './app-router';
import { type AsksBeforeLeaving, mayLeaveGuard } from './may-leave.guard';

let answer = false;

@Component({ template: '' })
class Page {}

@Component({ template: '' })
class AskingPage implements AsksBeforeLeaving {
  mayLeave(): boolean {
    return answer;
  }
}

describe('the router of the app', () => {
  it('stays at its place in the history when a page is not left with the Back of the browser', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideAppRouter([
          { path: 'first', component: Page },
          { path: 'second', component: Page },
          { path: 'asking', component: AskingPage, canDeactivate: [mayLeaveGuard] },
        ]),
      ],
    });
    const harness = await RouterTestingHarness.create();
    const router = TestBed.inject(Router);
    const location = TestBed.inject(Location);
    router.setUpLocationChangeListener();
    for (const url of ['/first', '/second', '/asking']) await harness.navigateByUrl(url);

    answer = false;
    for (let times = 0; times < 2; times++) {
      location.back();
      expect(location.path()).toBe('/second');
      await vi.waitFor(() => expect(location.path()).toBe('/asking'));
      expect(router.url).toBe('/asking');
    }

    // Still one step to the page before, and not one too many.
    answer = true;
    location.back();
    await vi.waitFor(() => expect(router.url).toBe('/second'));
    expect(location.path()).toBe('/second');
  });
});
