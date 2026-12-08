// The app loads Pane's tokens.css and components.css through the `styles` of angular.json; the unit tests do not get
// them from the build, so this setup file puts them into the page the same way. Since Pane 0.2.0 its components bring
// no CSS of their own (CSP style-src 'self', ADR 0021, Pane ADR 0013): host elements, empty slots and icons get their
// rules from components.css, and jsdom computes the cascade, so a spec can ask getComputedStyle what they do.
// process.getBuiltinModule keeps node:fs out of the test bundle, which is built for the browser. The paths are
// relative to apps/web, where `ng test` runs.
declare const process: {
  getBuiltinModule(id: 'node:fs'): { readFileSync(path: string, encoding: 'utf8'): string };
};
export {};

const fs = process.getBuiltinModule('node:fs');
for (const file of ['tokens.css', 'components.css']) {
  const style = document.createElement('style');
  style.textContent = fs.readFileSync(`node_modules/@manni2805/pane/styles/${file}`, 'utf8');
  document.head.append(style);
}
