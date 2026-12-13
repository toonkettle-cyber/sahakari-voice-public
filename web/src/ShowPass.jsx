// B9.6 (S-M15) show at the office: a full-screen green pass with a RUNNING seconds clock, so the clerk
// can see it is live and not a screenshot. Opening it asks GET_LOAN again (never stale; counts towards
// the rate limit like any question). Closes itself after 2 minutes. Saved figures show their time.
import { useEffect, useState } from 'react';
import { query } from './api.js';
import { Icon, Avatar, Button } from './ui.jsx';
import { rupees, dayMonth, clock, longDate } from './fmt.js';
import { localFor } from './strings.js';

export const PASS_MS = 2 * 60 * 1000;

/** Seconds left before the pass closes itself. */
export const passSecondsLeft = (openedAt, now) => Math.max(0, Math.ceil((openedAt + PASS_MS - now) / 1000));

export default function ShowPass({ t, lang, member, society, onClose, onSessionEnded }) {
  const [r, setR] = useState(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [openedAt] = useState(() => Date.now());

  useEffect(() => {
    query('GET_LOAN')
      .then(setR)
      .catch((e) => (e.status === 401 ? onSessionEnded?.() : setFailed(true)));
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const left = passSecondsLeft(openedAt, now);
  useEffect(() => {
    if (left === 0) onClose();
  }, [left, onClose]);
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const name = member.nameLocal || member.nameMl;
  const n = r?.numbers || {};
  const ok = r && r.outcome === 'OK' && n.loanOutstanding != null;
  const saved = r && (r.source === 'cache' || r.source === 'snapshot');
  const iso = new Date(now).toISOString();
  const [hm, ss] = [clock(iso), clock(iso, { seconds: true }).slice(-2)];
  return (
    <section className="sv-pass-layer" role="dialog" aria-modal="true" aria-label={t('answer.show')}>
      <div className="sv-pass-top">
        <button type="button" className="sv-icon-btn" aria-label={t('back')} onClick={onClose}>
          <Icon name="close" />
        </button>
        <span className="sv-pass-closes" lang={lang}>
          {t('pass.closesIn', { s: left })}
        </span>
      </div>
      <div className="sv-pass">
        <div className="sv-pass-who">
          <Avatar name={name} size={48} />
          <span>
            <b>{name}</b>
            <span>{t('pass.member', { acct: `••${member.acctLast4}` })}</span>
          </span>
        </div>
        {!r && !failed && <p className="sv-pass-loading">{t('pass.loading')}</p>}
        {failed && <p className="sv-pass-loading">{localFor(lang).ui.slowFail}</p>}
        {r && !ok && <p className="sv-pass-loading">{r.textLocal ?? r.textMl}</p>}
        {ok && (
          <>
            <p className="sv-pass-label">{t('answer.loan')}</p>
            <p className="sv-pass-amount">{rupees(n.loanOutstanding)}</p>
            {n.nextDue && (
              <p className="sv-pass-due">
                {t('answer.nextDue')} · {dayMonth(n.nextDue, lang)}
                {n.emi != null && <> · {rupees(n.emi)}</>}
              </p>
            )}
            {saved && (
              <p className="sv-pass-saved">
                <Icon name="clock" size={18} /> {t('answer.chipSaved', { time: clock(r.asOf) })}
              </p>
            )}
          </>
        )}
        <div className="sv-pass-foot">
          <span>
            <span>{society.nameLocal || society.nameMl}</span>
            <span>{longDate(now, lang)}</span>
          </span>
          <span className="sv-pass-clock" aria-label={t('pass.clock')} lang="en">
            {hm}:<b>{ss}</b>
          </span>
        </div>
      </div>
      <p className="sv-note sv-pass-note">{t('pass.note')}</p>
      <Button kind="tonal" className="sv-btn-block" onClick={onClose}>
        {t('back')}
      </Button>
    </section>
  );
}
