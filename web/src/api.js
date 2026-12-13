// The session lives in an httpOnly cookie set by /api/login/pin; the page never sees the token and
// never sends who it is: the server takes the member from the session.
/** A4: fired when a request never reached the server (no internet): the app shows its offline banner. */
export const NET_FAIL_EVENT = 'sahakari:netfail';

async function call(path, opts = {}) {
  let r;
  try {
    r = await fetch(path, { cache: 'no-store', credentials: 'same-origin', ...opts });
  } catch (e) {
    if (e?.name !== 'AbortError' && typeof window !== 'undefined') window.dispatchEvent(new Event(NET_FAIL_EVENT));
    throw e;
  }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body.error || `HTTP ${r.status}`), { status: r.status, body });
  return body;
}
const post = (path, body, signal) => call(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });

export const getSocieties = () => call('/api/societies');

/** -> { members: [{ memberId, nameMl, nameEn, displayName, acctLast4 }] } (empty if not registered) */
export const lookupPhone = ({ societyId, phone }) => post('/api/login/phone', { societyId, phone });

/** -> { ok, societyId, member: { nameMl, nameEn, acctLast4 } }; throws .status 401 (bad PIN) / 423 (locked) */
export const loginPin = ({ societyId, phone, memberId, pin }) => post('/api/login/pin', { societyId, phone, memberId, pin });

/** -> { societyId, member } or throws .status 401 */
export const getSession = () => call('/api/session');

export const logout = () => post('/api/logout', {}).catch(() => {});

/**
 * Throws .status 401 when the session has ended.
 * trace: ask for "How Sahakari answered" (the public demo sends it anyway); recLang: the speech
 * recognition language ('ml-IN' | 'hi-IN' | 'en-IN'), or absent when typed.
 */
export const ask = ({ transcript, trace = false, recLang }, signal) => post('/api/ask', { transcript: transcript.slice(0, 300), ...(trace ? { trace: true } : {}), ...(recLang ? { recLang } : {}) }, signal);

/** Health ping for the offline banner -> true / false (never throws). */
export const ping = () =>
  fetch('/api/health', { cache: 'no-store' })
    .then((r) => r.ok)
    .catch(() => false);

/** Unread reminders + notices for the logged-in member -> { items: [{ id, kind, lang, textLocal, textEn }] } */
export const getInbox = () => call('/api/inbox');
export const markHeard = (id) => post(`/api/inbox/${encodeURIComponent(id)}/heard`, {});

// B9.6 (S-M15) show at the office: a fresh GET_LOAN (counts towards the rate limit like any question).
export const query = (intent) => post('/api/query', { intent });
