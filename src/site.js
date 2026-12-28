'use strict';
/* Which addresses belong to FoodBill, and which of them are things to print. No Electron in here, so it is easy to test. */

const DEFAULT_SITE = 'https://fb.ttechnology.in';

const parse = (url) => { try { return new URL(url); } catch { return null; } };
const sameSite = (url, site) => parse(url)?.origin === new URL(site).origin;

/** '/orders/12/invoice?print=1' → what to print, or null. Only ?print=1 means "print now"; without it the page is just being looked at. */
function printTarget(url, site) {
  const u = parse(url);
  if (!u || u.origin !== new URL(site).origin || u.searchParams.get('print') !== '1') return null;
  const bill = /^\/orders\/(\d+)\/invoice$/.exec(u.pathname);
  const kot = /^\/kots\/(\d+)\/print$/.exec(u.pathname);
  if (!bill && !kot) return null;
  u.searchParams.delete('print'); // or the page would open its own print dialog
  return { kind: bill ? 'bill' : 'kot', id: Number((bill || kot)[1]), url: u.href };
}

/**
 * Kitchen tickets this PC still has to print. Old ones stay quiet, except those that were not on the list at the last look (`seen`):
 * a phone that had no internet sends its orders late, with the time they were taken.
 */
function kotsToPrint(feed, done, seen = null, now = Date.now(), maxAgeMs = 10 * 60000) {
  if (!feed?.print_enabled || !Array.isArray(feed.active)) return [];
  return feed.active.filter((k) => !k.printed && !done.has(k.id) && ((seen && !seen.has(k.id)) || now - Date.parse(k.created_at) < maxAgeMs));
}

module.exports = { DEFAULT_SITE, sameSite, printTarget, kotsToPrint };
