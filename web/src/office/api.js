// Office desk API client. Everything goes to the bridge on THIS PC (same origin, 127.0.0.1:7070):
// POST + JSON + the console token from the page + the staff session. Nothing here calls the cloud.
const token = () => document.querySelector('meta[name="console-token"]')?.content || '';
let session = sessionStorage.getItem('office-session') || null;
let onSignedOut = () => {};

export const setSession = (sid) => {
  session = sid;
  if (sid) sessionStorage.setItem('office-session', sid);
  else sessionStorage.removeItem('office-session');
};
export const hasSession = () => Boolean(session);
export const whenSignedOut = (fn) => {
  onSignedOut = fn;
};

export async function office(path, body = {}) {
  const r = await fetch(`/api/office/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-console-token': token(), ...(session ? { 'x-office-session': session } : {}) },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && j.error === 'SIGNED_OUT') {
    setSession(null);
    onSignedOut();
  }
  if (!r.ok) throw Object.assign(new Error(j.message || j.error || `HTTP ${r.status}`), { status: r.status, body: j });
  return j;
}

export const rupees = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
export const dmy = (iso) => (iso ? new Date(iso + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '—');
export const hhmm = (iso) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
