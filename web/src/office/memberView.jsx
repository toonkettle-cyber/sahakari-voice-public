// S-O9 "Turn the screen to the member" (O-TURN-01). Full screen, member-facing, in HER language: her
// name, masked member no., loan left, next due + amount, savings, loan journey dots (when the books
// have the loan plan), "from the society's records, now" + a running clock, and "hear it aloud".
// Only that member: no nav, no totals, no other names. A dark strip on top is for the clerk:
// "Showing to member … Turn back to me · Esc". Esc, the strip button or 60 s idle returns to the desk.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../ui.jsx';
import { journeyView } from '../loanJourney.js';
import { office } from './api.js';

export const IDLE_RETURN_MS = 60 * 1000;
const STR = {
  ml: {
    loan: 'ലോൺ ബാക്കി',
    next: 'അടുത്ത അടവ്',
    savings: 'സമ്പാദ്യം',
    journey: 'ലോൺ യാത്ര',
    paid: (p, t) => `${t}-ൽ ${p} അടവുകൾ അടച്ചു`,
    from: 'സംഘത്തിന്റെ കണക്കിൽ നിന്ന്, ഇപ്പോൾ',
    hear: 'ഉറക്കെ കേൾക്കാം',
    no: 'അംഗ നമ്പർ',
    speech: (m, d) => `${m.name}, ലോൺ ബാക്കി ${m.loanOutstanding} രൂപ. അടുത്ത അടവ് ${d}, ${m.emi} രൂപ. സമ്പാദ്യം ${m.savings} രൂപ.`,
    voice: 'ml-IN',
    locale: 'ml-IN',
  },
  hi: {
    loan: 'लोन बाकी',
    next: 'अगली किस्त',
    savings: 'बचत',
    journey: 'लोन की यात्रा',
    paid: (p, t) => `${t} में से ${p} किस्तें भरीं`,
    from: 'समिति के खाते से, अभी',
    hear: 'ज़ोर से सुनें',
    no: 'सदस्य संख्या',
    speech: (m, d) => `${m.name}, लोन बाकी ${m.loanOutstanding} रुपये. अगली किस्त ${d}, ${m.emi} रुपये. बचत ${m.savings} रुपये.`,
    voice: 'hi-IN',
    locale: 'hi-IN',
  },
  en: {
    loan: 'Loan left',
    next: 'Next due',
    savings: 'Savings',
    journey: 'Loan journey',
    paid: (p, t) => `${p} of ${t} instalments paid`,
    from: "From the society's records, now",
    hear: 'Hear it aloud',
    no: 'Member no.',
    speech: (m, d) => `${m.name}, loan left ${m.loanOutstanding} rupees. Next due ${d}, ${m.emi} rupees. Savings ${m.savings} rupees.`,
    voice: 'en-IN',
    locale: 'en-IN',
  },
};
const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');

export function MemberView({ ctx, go }) {
  const [m, setM] = useState(null);
  const [err, setErr] = useState('');
  const [clock, setClock] = useState(() => new Date());
  const lastAct = useRef(Date.now());
  const memberId = ctx.showMember;

  const back = useCallback(
    (why) => {
      try {
        window.speechSynthesis?.cancel();
      } catch {
        /* none */
      }
      office('member-view/close', { why }).catch(() => {});
      go('ask');
    },
    [go],
  );

  useEffect(() => {
    if (!memberId) {
      go('ask');
      return;
    }
    office('member-view', { memberId })
      .then((r) => setM(r.member))
      .catch((e) => setErr(e.message));
  }, [memberId, go]);

  useEffect(() => {
    const key = (e) => {
      lastAct.current = Date.now();
      if (e.key === 'Escape') back('esc');
    };
    const touch = () => (lastAct.current = Date.now());
    window.addEventListener('keydown', key);
    window.addEventListener('mousedown', touch);
    window.addEventListener('touchstart', touch);
    const t = setInterval(() => {
      setClock(new Date());
      if (Date.now() - lastAct.current > IDLE_RETURN_MS) back('timeout');
    }, 1000);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('mousedown', touch);
      window.removeEventListener('touchstart', touch);
      clearInterval(t);
    };
  }, [back]);

  const S = STR[m?.lang] || STR.en;
  const due = m?.nextDue ? new Date(m.nextDue + 'T00:00:00Z').toLocaleDateString(S.locale, { day: 'numeric', month: 'long', timeZone: 'UTC' }) : '—';
  const hear = () => {
    try {
      const u = new SpeechSynthesisUtterance(S.speech(m, due));
      u.lang = S.voice;
      const v = window.speechSynthesis.getVoices().find((x) => x.lang === S.voice);
      if (v) u.voice = v;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch {
      /* no speech: the figures are on screen */
    }
  };
  const j = m ? journeyView(m) : null;

  return (
    <div className="ov-turn" lang={m?.lang || 'en'}>
      <div className="ov-strip" lang="en">
        <span>
          Showing to member{m ? ` ${m.nameEn || ''} ${m.memberMasked}` : ''} · returns to the desk after 60 s idle
        </span>
        <button type="button" onClick={() => back('button')}>
          Turn back to me · Esc
        </button>
      </div>
      {err && <p className="of-err">{err}</p>}
      {m && (
        <main className="ov-body">
          <div className="ov-who">
            <div className="ov-name">{m.name}</div>
            <div className="ov-no">
              {S.no} {m.memberMasked}
            </div>
          </div>
          <section className="ov-card">
            <span className="ov-label">{S.loan}</span>
            <b className="ov-amount">{inr(m.loanOutstanding)}</b>
            <div className="ov-kv">
              <span>{S.next}</span>
              <b>
                {due} · {inr(m.emi)}
              </b>
            </div>
            <div className="ov-kv">
              <span>{S.savings}</span>
              <b>{inr(m.savings)}</b>
            </div>
            {j?.mode === 'dots' && (
              <div className="ov-journey">
                <span className="ov-label">
                  {S.journey} · {S.paid(j.paid, j.total)}
                </span>
                <div className="sv-dots-grid" role="img" aria-label={S.paid(j.paid, j.total)}>
                  {j.rows.map((row, i) => (
                    <div className="sv-dot-row" key={i}>
                      {row.map((d, k) => (
                        <i key={k} className={`sv-jdot is-${d}`} />
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
          <div className="ov-foot">
            <span className="ov-live">
              <span className="of-dot" />
              {S.from} · {clock.toLocaleTimeString(S.locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
            <button type="button" className="ov-hear" onClick={hear}>
              <Icon name="speaker" size={28} />
              {S.hear}
            </button>
          </div>
        </main>
      )}
    </div>
  );
}
