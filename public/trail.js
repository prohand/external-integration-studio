// -----------------------------------------------------------------------------
// Place of the pages in the history of the browser. Each entry is numbered
// (history.state), to come back on the entry of the page shown when the user
// stays on it: rewriting the address would leave a double, or lose a page.
// -----------------------------------------------------------------------------

/** @param {{ history: History, location: Location }} browser - `window`, or a fake one */
export function pageTrail(browser) {
  let here = -1; // number of the current entry
  let address = null;
  let shown = null; // { number, address } of the page drawn

  /** The current entry, numbered when it is a new one. */
  const mark = () => {
    const { history, location } = browser;
    const known = history.state?.trail;
    if (Number.isInteger(known)) here = known;
    else {
      if (location.hash !== address) here += 1; // same address: the browser replaced the entry
      history.replaceState({ ...history.state, trail: here }, '');
    }
    address = location.hash;
  };

  return {
    mark,
    /** The page of the current entry is drawn. */
    draw() {
      mark();
      shown = { number: here, address };
    },
    /** The current entry is the one of the page drawn: nothing to draw. */
    onShown() {
      mark();
      return shown?.number === here && shown.address === address;
    },
    /** Back on the entry of the page drawn (a hashchange follows). */
    stay() {
      mark();
      if (shown && shown.number !== here) browser.history.go(shown.number - here);
    },
  };
}
