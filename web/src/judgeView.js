// Judge view (public demo on a desktop browser): the judge's guide on the left and the real member
// app in a phone frame on the right. Pure helpers, so the rules are testable without a browser.
//
// Only when DEMO_PUBLIC is on, the window is at least JUDGE_MIN_WIDTH wide, and we are not already
// the app inside the frame (/?embed=1). Otherwise the page is exactly the normal member app.

export const JUDGE_MIN_WIDTH = 1024;
export const EMBED_URL = '/?embed=1';

export const isEmbedded = (search = '') => new URLSearchParams(search).get('embed') === '1';

export function showJudgeView({ isPublic, width, embedded }) {
  return Boolean(isPublic) && !embedded && Number(width) >= JUDGE_MIN_WIDTH;
}

// "Use this member": the judge view tells the framed app which society + phone to pre-fill.
// Same-origin postMessage only; the PIN is never sent — it is still typed on the keypad.
export const USE_MEMBER = 'sahakari:use-member';

export const useMemberMessage = ({ societyId, phone }) => ({ type: USE_MEMBER, societyId, phone });

/** -> { societyId, phone } for a well-formed message, else null. */
export function readUseMember(data) {
  if (!data || typeof data !== 'object' || data.type !== USE_MEMBER) return null;
  const { societyId, phone } = data;
  if (typeof societyId !== 'string' || !/^[A-Z]{1,3}$/.test(societyId)) return null;
  if (typeof phone !== 'string' || !/^\d{10}$/.test(phone)) return null;
  return { societyId, phone };
}
