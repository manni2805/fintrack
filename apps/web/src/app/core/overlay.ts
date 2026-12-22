/**
 * Whether a sheet, a dialog or a menu is open: Pane puts each of them into a layer of its own and
 * takes it away afterwards.
 */
export const isOverlayOpen = (document: Document): boolean =>
  document.querySelector('.pn-layer') !== null;
