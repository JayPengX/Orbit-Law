// Where a tap opens what it names (Jay 2026-12-07, one way across the apps:
// Orbit-Core docs/DESIGN.md §12). A thing opens over where you are, and ✕
// is back there; only 法規's and 立法's own lists open their pages in place.
// kind 'law': a law (#law=…); anything else: one of 立法's pages (a bill, a
// 立委, a meeting, a budget, a 預告). inSheet: tapped in an open sheet.
export function opensOver({ kind, tab, inSheet }) {
  if (inSheet) return true;
  if (kind === 'law') return tab === 'ask';
  return tab !== 'bills';
}

// The laws read over where you are (問法律, a sheet): each a sheet over the
// one before, holding what the reader showed before it opened, given back
// when it closes. Closing one takes the ones over it with it.
export function overReads() {
  const list = [];
  return {
    get length() {
      return list.length;
    },
    // The first one opened (closing it gives back what was there before any).
    get bottom() {
      return list[0] || null;
    },
    open(entry) {
      list.push(entry);
      return entry;
    },
    // The entries gone with `entry` (itself first), or [] once it's gone.
    closed(entry) {
      const i = list.indexOf(entry);
      return i < 0 ? [] : list.splice(i);
    },
    // The entry whose reader is `host` (its ✕ closes that one).
    of(host) {
      return list.find(e => e.host === host) || null;
    }
  };
}
