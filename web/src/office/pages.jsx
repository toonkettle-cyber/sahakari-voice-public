// Office desk pages (S-O*). Each page gets { me, ctx, go, bridge }.
import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../ui.jsx';
import { office, rupees, dmy, hhmm } from './api.js';
import { VoiceBar, say } from './voice.jsx';
import { SlipPage, DayBookPage } from './daybook.jsx';
import { OutPage } from './out.jsx';
import { MemberView } from './memberView.jsx';
import { LANG_ML, LANG_EN } from '../strings.js';
import { briefLines, firstPlayToday } from './brief.js';

const Soon = ({ what, text }) => (
  <section className="of-card">
    <h2>{what}</h2>
    <p className="of-muted">{text || 'Coming soon.'}</p>
  </section>
);

function TodayStrip({ refreshKey }) {
  const [t, setT] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    office('today')
      .then((r) => (setT(r), setErr('')))
      .catch((e) => setErr(e.message));
  }, [refreshKey]);
  if (err) return <p className="of-err">{err}</p>;
  if (!t) return null;
  return (
    <div className="of-row">
      <div className="of-stat">
        <span>Collections today</span>
        <b>{rupees(t.collections.total)}</b>
        <span>
          {t.collections.n} {t.collections.n === 1 ? 'payment' : 'payments'} in the books
        </span>
      </div>
      <div className="of-stat">
        <span>Dues in the next 10 days</span>
        <b>{t.dues.count} members</b>
        <span>{rupees(t.dues.total)} expected</span>
      </div>
      <div className="of-stat">
        <span>Overdue</span>
        <b>{t.overdue.count} members</b>
        <span>{rupees(t.overdue.total)}</span>
      </div>
    </div>
  );
}

const name2 = (r) => (
  <>
    {r.nameEn || r.name}
    {r.nameEn && r.name && r.name !== r.nameEn ? <small className="of-muted"> · {r.name}</small> : null}
  </>
);

function ListTable({ result }) {
  const rows = result.rows || [];
  if (!rows.length) return null;
  const dueCol = result.type !== 'COLLECTIONS_TODAY';
  return (
    <div className="of-table">
      <table>
        <thead>
          <tr>
            <th>Member no.</th>
            <th>Name</th>
            <th>Phone</th>
            {dueCol && <th>Due date</th>}
            <th style={{ textAlign: 'right' }}>{result.type === 'OVERDUE_LIST' ? 'Overdue' : result.type === 'DUES_NEXT_DAYS' ? 'Instalment' : 'Amount'}</th>
            {dueCol && <th style={{ textAlign: 'right' }}>Days</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.memberId + i}>
              <td>{r.memberId}</td>
              <td>{name2(r)}</td>
              <td>{r.phoneMasked}</td>
              {dueCol && <td>{dmy(r.nextDue)}</td>}
              <td style={{ textAlign: 'right' }}>{rupees(r.amount)}</td>
              {dueCol && <td style={{ textAlign: 'right' }}>{r.days}</td>}
            </tr>
          ))}
          <tr className="of-total">
            <td colSpan={2}>Total</td>
            <td colSpan={dueCol ? 2 : 1}>
              {rows.length} {rows.length === 1 ? 'row' : 'rows'}
            </td>
            <td style={{ textAlign: 'right' }}>{rupees(rows.reduce((t, r) => t + r.amount, 0))}</td>
            {dueCol && <td />}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function MemberCard({ result, onShow }) {
  const s = result;
  return (
    <section className="of-card">
      <div className="of-member-head">
        <div>
          <span className="of-label">{s.memberId}</span>
          <div className="of-big">{name2(s)}</div>
          <span className="of-muted">Phone {s.phoneMasked}</span>
        </div>
        {onShow && (
          <button type="button" className="of-btn primary" onClick={onShow} title="Show to member (F2)">
            <Icon name="users" size={20} />
            Show to member · F2
          </button>
        )}
      </div>
      {s.type === 'MEMBER_SUMMARY' && (
        <>
          <div className="of-kv">
            <span>Loan left</span>
            <b>{rupees(s.loanOutstanding)}</b>
          </div>
          <div className="of-kv">
            <span>Next due</span>
            <span>
              {dmy(s.nextDue)} · {rupees(s.emi)}
              {s.overdueDays ? <b className="of-err"> · overdue {s.overdueDays} d</b> : null}
            </span>
          </div>
          <div className="of-kv">
            <span>Savings</span>
            <b>{rupees(s.savings)}</b>
          </div>
          <div className="of-kv">
            <span>Interest rate</span>
            <span>{s.rate}%</span>
          </div>
        </>
      )}
      {(s.txns || []).length > 0 && (
        <div className="of-table">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Particulars</th>
                <th style={{ textAlign: 'right' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {s.txns.map((t, i) => (
                <tr key={i}>
                  <td>{dmy(t.date)}</td>
                  <td>{t.narration || (t.kind === 'CR' ? 'Payment' : 'Loan given')}</td>
                  <td style={{ textAlign: 'right' }}>
                    {t.kind === 'CR' ? '' : '−'}
                    {rupees(t.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function AskPage({ go, ctx }) {
  const [ans, setAns] = useState(ctx.lastAnswer || null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [refresh, setRefresh] = useState(0);

  const show = useCallback((a) => {
    setAns(a);
    if (a?.speech) say(a.speech);
  }, []);
  const ask = async (text) => {
    setBusy(true);
    setErr('');
    try {
      show(await office('ask', { text }));
      setRefresh((x) => x + 1);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const pick = async (memberId) => show({ ...(await office('member', { memberId, focus: ans?.focus })), understood: ans?.understood });
  const single = ans?.kind === 'member' ? ans.result : null;
  const showMember = useCallback(() => single && go('member-view', { showMember: single.memberId, lastAnswer: ans }), [single, go, ans]);

  // F2 opens the member-facing view for a single-member answer (O-TURN-01)
  useEffect(() => {
    const k = (e) => {
      if (e.key === 'F2' && single) {
        e.preventDefault();
        showMember();
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [single, showMember]);

  return (
    <>
      <VoiceBar onSubmit={ask} understood={ans?.understood} busy={busy} />
      <TodayStrip refreshKey={refresh} />
      {err && <p className="of-err">{err}</p>}
      {ans && (
        <section className="of-card of-answer">
          <p className="of-big">{ans.speech}</p>
          {ans.kind === 'list' && <p className="of-muted">Spoken as a summary. The list is shown, not read aloud.</p>}
          {ans.kind === 'choice' && (
            <div className="of-staff-list">
              {ans.matches.map((m) => (
                <button key={m.memberId} type="button" className="of-choice" onClick={() => pick(m.memberId)}>
                  <span>
                    <b>
                      {m.memberId} · {m.nameEn || m.name}
                    </b>
                    <small>
                      {m.name} · phone {m.phoneMasked}
                    </small>
                  </span>
                </button>
              ))}
            </div>
          )}
          {ans.kind === 'list' && <ListTable result={ans.result} />}
          <p className="of-muted of-foot-note">Read-only · office allowlist{ans.intent ? ` (${ans.intent.type}) · ${ans.intent.flow}` : ''} · logged on this PC · nothing sent to the cloud</p>
        </section>
      )}
      {single && <MemberCard result={single} onShow={showMember} />}
      {!ans && (
        <section className="of-card">
          <h2>Try asking</h2>
          {['Lakshmi’s loan balance', 'Who is overdue this week?', 'Today’s collection', 'Dues in the next 10 days', 'Janaki’s last payments', 'ഈ ആഴ്ച കുടിശ്ശിക ഉള്ളവർ ആരൊക്കെ?'].map((q) => (
            <button key={q} type="button" className="of-link-row" onClick={() => ask(q)}>
              <Icon name="chevron" size={18} />
              {q}
            </button>
          ))}
        </section>
      )}
    </>
  );
}

/** Speak the brief in Malayalam when this PC has a Malayalam voice, else in English. */
function speakBrief(lines) {
  const hasMl = typeof window !== 'undefined' && window.speechSynthesis?.getVoices().some((v) => v.lang === 'ml-IN');
  if (hasMl) say(lines.local, 'ml-IN');
  else say(lines.en, 'en-IN');
}

const reasonOf = (r) => (r.reason === 'due_today' ? 'Due today' : `Overdue ${r.days} ${r.days === 1 ? 'day' : 'days'}`);

/** H1 / S-O0 / O-BRIEF-01: the Today page with the spoken morning brief. */
function TodayPage({ go, me }) {
  const [b, setB] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    office('brief')
      .then((r) => {
        setB(r);
        const lines = briefLines(r, { ml: LANG_ML, en: LANG_EN });
        if (firstPlayToday(window.localStorage, me?.id || r.staff.id, r.date)) setTimeout(() => speakBrief(lines), 400);
      })
      .catch((e) => setErr(e.message));
  }, [me?.id]);
  const lines = b ? briefLines(b, { ml: LANG_ML, en: LANG_EN }) : null;
  return (
    <>
      <TodayStrip refreshKey={0} />
      <section className="of-card">
        <div className="of-member-head">
          <h2>Morning brief</h2>
          <button type="button" className="of-btn" disabled={!lines} onClick={() => speakBrief(lines)}>
            <Icon name="speaker" size={18} />
            Play
          </button>
        </div>
        {err && <p className="of-err">{err}</p>}
        {lines && (
          <>
            <p lang="ml" style={{ fontSize: 18 }}>
              {lines.local}
            </p>
            <p className="of-muted">{lines.en}</p>
          </>
        )}
        <p className="of-muted">Plays once a day when you unlock; Play repeats it. Counts only: no member names are spoken. Made on this office PC.</p>
      </section>
      {b && (
        <section className="of-card">
          <h2>Likely at the counter today</h2>
          {b.likely.length ? (
            <div className="of-table">
              <table>
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>No.</th>
                    <th style={{ textAlign: 'right' }}>Amount</th>
                    <th>Why</th>
                  </tr>
                </thead>
                <tbody>
                  {b.likely.map((r) => (
                    <tr key={r.memberId}>
                      <td>{name2(r)}</td>
                      <td>{r.memberId}</td>
                      <td style={{ textAlign: 'right' }}>{rupees(r.amount)}</td>
                      <td>{reasonOf(r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="of-muted">No dues today and no one overdue in the last week.</p>
          )}
        </section>
      )}
      {b && (
        <section className="of-card">
          <h2>Before you open the counter</h2>
          <ul className="of-checklist">
            <li>
              <button type="button" className="of-link-inline" onClick={() => go('daybook')}>
                Day book
              </button>{' '}
              ·{' '}
              {b.open.count
                ? `${b.open.count} earlier ${b.open.count === 1 ? 'entry is' : 'entries are'} not in the books yet${b.open.flagged ? ` (${b.open.flagged} flagged)` : ''}`
                : 'everything earlier is in the books'}
            </li>
            <li>
              <button type="button" className="of-link-inline" onClick={() => go('ask')}>
                Ask the books
              </button>{' '}
              · {b.overdue.count} overdue, {rupees(b.overdue.total)} in all
            </li>
            <li>
              <button type="button" className="of-link-inline" onClick={() => go('notices')}>
                Notices &amp; reminders
              </button>{' '}
              · send today’s due reminders from the society admin
            </li>
          </ul>
        </section>
      )}
    </>
  );
}

function ActivityPage() {
  const [rows, setRows] = useState(null);
  const [staff, setStaff] = useState('');
  useEffect(() => {
    office('activity', staff ? { staff } : {})
      .then((r) => setRows(r.rows))
      .catch(() => setRows([]));
  }, [staff]);
  const names = [...new Set((rows || []).map((r) => r.staff).filter(Boolean))];
  return (
    <section className="of-card">
      <div className="of-member-head">
        <div>
          <h2>Activity on this PC</h2>
          <p className="of-muted">Kept on this office PC for 90 days. Staff, what was asked, and the outcome — no balances. Amounts appear only for posted slips.</p>
        </div>
        <select value={staff} onChange={(e) => setStaff(e.target.value)} aria-label="Filter by staff">
          <option value="">All staff</option>
          {names.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </div>
      <div className="of-table">
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Staff</th>
              <th>What</th>
              <th>Outcome</th>
            </tr>
          </thead>
          <tbody>
            {(rows || []).map((r, i) => (
              <tr key={i}>
                <td>
                  {dmy(r.ts.slice(0, 10))} {hhmm(r.ts)}
                </td>
                <td>{r.staff || '—'}</td>
                <td>{r.intent}</td>
                <td>
                  {r.outcome}
                  {r.amount ? ` · ${rupees(r.amount)}` : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export const pages = {
  today: TodayPage,
  ask: AskPage,
  slip: SlipPage,
  daybook: DayBookPage,
  notices: () => <Soon what="Notices & reminders" text="Notices and due reminders are sent from the society admin (/admin → Notices) for now; they reach members' inboxes through the cloud, as before. Moving them to this desk (S-O5) is next." />,
  activity: ActivityPage,
  minutes: () => <Soon what="Committee minutes by voice" text="Dictating committee minutes (S-O11) is on the roadmap, not in this build." />,
  out: OutPage,
  'member-view': MemberView,
};
