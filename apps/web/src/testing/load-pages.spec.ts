import { Component } from '@angular/core';
import type { Routes } from '@angular/router';
import { loadPages } from './load-pages';

@Component({ template: '' })
class Page {}

describe('loadPages', () => {
  const loaded: string[] = [];
  const page = (name: string) => () => {
    loaded.push(name);
    return Promise.resolve(Page);
  };
  const routes: Routes = [
    { path: 'login', loadComponent: page('login') },
    {
      path: '',
      loadComponent: page('shell'),
      children: [
        { path: '', loadComponent: page('start') },
        { path: 'goals/:id', loadComponent: page('goal') },
      ],
    },
  ];
  loadPages(routes, 'goals/:id');

  it('loads the page and the shell around it, and nothing else', () => {
    expect(loaded).toEqual(['goal', 'shell']);
  });

  it('gives the router what is loaded, without loading it again', async () => {
    expect(await routes[1]?.children?.[1]?.loadComponent?.()).toBe(Page);
    expect(loaded).toEqual(['goal', 'shell']);
  });
});
