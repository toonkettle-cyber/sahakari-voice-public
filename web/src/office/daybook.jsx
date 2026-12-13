// Voice counter slip (S-O4; O-SLIP-01/02) and day book (S-O8; O-DAYBOOK-01..03). ADR-05: capture ->
// check -> approve -> post -> match. Voice prepares, a person posts. Sahakari never issues receipts.
import { useEffect, useState } from 'react';
import { Icon } from '../ui.jsx';
import { office, rupees, hhmm } from './api.js';
import { VoiceBar, say } from './voice.jsx';

const KINDS = [
  ['LOAN_REPAYMENT', 'Loan repayment'],
  ['SAVINGS_DEPOSIT', 'Savings deposit'],
];
const MODES = [
  ['cash', 'Cash'],
  ['upi', 'UPI'],
  ['cheque', 'Cheque'],
];
const kindLabel = (k) => (KINDS.find(([v]) => v === k) || [k, k])[1];
const modeLabel = (m) => (MODES.find(([v]) => v === m) || [m, m])[1];
const STATUS = { draft: 'Draft', checked: 'Checked', approved: 'Approved', in_books: 'In books', flagged: 'Flagged', void: 'Void' };

export function SlipPage({ go }) {
  const [slip, setSlip] = useState({});
  const [ask, setAsk] = useState(null);
  const [readBack, setReadBack] = useState(null);
  const [choices, setChoices] = useState(null);
  const [saved, setSaved] = useState(null);
  const [err, setErr] = useState('');

  const asking = slip.missing?.[0] || null;
  const apply = (r) => {
    setSlip(r.slip);
    setChoices(r.slip.choices || null);
    setAsk(r.ask);
    setReadBack(r.readBack);
    say(r.readBack || r.ask);
  };
  const hear = async (text) => {
    setErr('');
    setSaved(null);
    try {
      apply(await office('slip/parse', { text, slip, asking: slip.missing?.length ? asking : null }));
    } catch (e) {
      setErr(e.message);
    }
  };
  const setField = async (field, value) => {
    const next = { ...slip, [field]: value };
    // re-check the slip on the bridge (same rules as voice) without saying anything new
    try {
      apply(await office('slip/parse', { text: '', slip: next }));
    } catch (e) {
      setErr(e.message);
    }
  };
  const pick = (m) => setField('memberId', m.memberId);
  const save = async () => {
    try {
      const r = await office('daybook/add', { memberId: slip.memberId, memberName: slip.memberName, kind: slip.kind, amount: slip.amount, mode: slip.mode });
      setSaved(r.entry);
      say(`Saved to the day book, ${r.entry.id}.`);
      setSlip({});
      setAsk(null);
      setReadBack(null);
    } catch (e) {
      setErr(e.message);
    }
  };

  return (
    <>
      <VoiceBar onSubmit={hear} placeholder={ask && slip.missing?.length ? ask : 'Say: Janaki, loan repayment, four thousand five hundred, cash'} understood={ask ? `Asking: ${ask}` : readBack ? 'Slip filled — check it' : null} />
      <p className="of-muted">Receipt now? Post it in the accounts software as usual (Lane 1). This slip is for “receipt later” (Lane 2): it goes into the day book; Sahakari never issues receipts.</p>
      <section className="of-card">
        <h2>Counter slip</h2>
        {choices && (
          <div className="of-staff-list">
            {choices.map((m) => (
              <button key={m.memberId} type="button" className="of-choice" onClick={() => pick(m)}>
                <span>
                  <b>
                    {m.memberId} · {m.nameEn || m.name}
                  </b>
                  <small>phone {m.phoneMasked}</small>
                </span>
              </button>
            ))}
          </div>
        )}
        <div className="of-slip-grid">
          <label className="of-field">
            <span>Member</span>
            <input type="text" value={slip.memberLabel || slip.name || slip.memberId || ''} placeholder="Name or member no." onChange={(e) => setSlip({ ...slip, name: e.target.value, memberId: null, memberLabel: null })} onBlur={(e) => e.target.value && !slip.memberId && hear(e.target.value)} className={asking === 'member' ? 'of-missing' : ''} />
          </label>
          <label className="of-field">
            <span>Kind</span>
            <select value={slip.kind || ''} onChange={(e) => setField('kind', e.target.value || null)} className={asking === 'kind' ? 'of-missing' : ''}>
              <option value="">—</option>
              {KINDS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="of-field">
            <span>Amount (₹)</span>
            <input type="text" inputMode="numeric" value={slip.amount ?? ''} onChange={(e) => setField('amount', /^\d{1,7}$/.test(e.target.value) ? Number(e.target.value) : null)} className={asking === 'amount' ? 'of-missing' : ''} />
          </label>
          <label className="of-field">
            <span>Mode</span>
            <select value={slip.mode || ''} onChange={(e) => setField('mode', e.target.value || null)} className={asking === 'mode' ? 'of-missing' : ''}>
              <option value="">—</option>
              {MODES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="of-field">
            <span>Date</span>
            <input type="text" value="Today" readOnly />
          </label>
        </div>
        {ask && <p className="of-big">{ask}</p>}
        {readBack && (
          <>
            <p className="of-big">{readBack}</p>
            <div className="of-row">
              <button type="button" className="of-btn primary" onClick={save}>
                <Icon name="check" size={18} />
                Save to day book
              </button>
              <button type="button" className="of-btn" onClick={() => say(readBack)}>
                <Icon name="replay" size={18} />
                Read back again
              </button>
              <button type="button" className="of-btn" onClick={() => (setSlip({}), setReadBack(null), setAsk(null))}>
                Clear
              </button>
            </div>
          </>
        )}
        {saved && (
          <p className="of-ok">
            Saved {saved.id} to the day book as a draft ({rupees(saved.amount)}).{' '}
            <button type="button" className="of-btn small" onClick={() => go('daybook')}>
              Open the day book
            </button>
          </p>
        )}
        {err && <p className="of-err">{err}</p>}
        <p className="of-muted of-foot-note">Every field is editable · read back before saving · cap ₹1,00,000 · nothing posts without a person · nothing is sent to the cloud</p>
      </section>
    </>
  );
}

export function DayBookPage() {
  const [d, setD] = useState(null);
  const [staff, setStaff] = useState([]);
  const [counted, setCounted] = useState('');
  const [sec, setSec] = useState('');
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const load = () =>
    office('daybook/day')
      .then((r) => setD(r))
      .catch((e) => setErr(e.message));
  useEffect(() => {
    load();
    office('staff').then((r) => {
      const secs = r.staff.filter((s) => s.role === 'secretary');
      setStaff(secs);
      if (secs[0]) setSec(secs[0].id);
    });
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);
  const act = async (path, body, done) => {
    setErr('');
    setMsg('');
    try {
      const r = await office(path, body);
      if (done) setMsg(done(r));
      await load();
    } catch (e) {
      setErr(e.message);
    }
  };
  if (!d) return err ? <p className="of-err">{err}</p> : null;
  const drafts = d.entries.filter((e) => e.status === 'draft');
  const approved = d.entries.filter((e) => e.status === 'approved');
  const diff = /^\d+$/.test(counted) ? Number(counted) - d.cashRecorded : null;

  return (
    <>
      {d.earlier.length > 0 && (
        <section className="of-banner-amber" role="status">
          <Icon name="clock" size={20} />
          <span>
            {d.earlier.filter((e) => e.status === 'flagged').length} entries from earlier days are <b>not found in the books</b> ({d.earlier.map((e) => `${e.id} · ${e.memberName} · ${rupees(e.amount)}`).join('; ')}). Check them with the accounts software.
          </span>
        </section>
      )}
      <div className="of-row">
        {[
          ['Loan repayments', d.byKind.LOAN_REPAYMENT],
          ['Savings deposits', d.byKind.SAVINGS_DEPOSIT],
          ['Cash', d.byMode.cash],
          ['UPI', d.byMode.upi],
          ['Cheque', d.byMode.cheque],
        ].map(([l, x]) => (
          <div key={l} className="of-stat">
            <span>{l}</span>
            <b>{rupees(x.total)}</b>
            <span>{x.n} entries</span>
          </div>
        ))}
      </div>
      <section className="of-card of-print-area">
        <div className="of-member-head">
          <h2>Day book · {d.date}</h2>
          <div className="of-row of-no-print">
            <button type="button" className="of-btn small" disabled={!drafts.length} onClick={() => act('daybook/check', { ids: drafts.map((e) => e.id) }, (r) => `${r.entries.length} marked checked.`)}>
              <Icon name="check" size={18} />
              Mark all drafts checked
            </button>
            <button type="button" className="of-btn small" onClick={() => window.print()}>
              Print list for keying
            </button>
          </div>
        </div>
        <div className="of-table">
          <table>
            <thead>
              <tr>
                <th>Entry</th>
                <th>Time</th>
                <th>Member</th>
                <th>Kind</th>
                <th>Mode</th>
                <th style={{ textAlign: 'right' }}>Amount</th>
                <th>Status</th>
                <th className="of-no-print" />
              </tr>
            </thead>
            <tbody>
              {d.entries.map((e) => (
                <tr key={e.id} className={e.status === 'void' ? 'of-void' : ''}>
                  <td>
                    {e.id}
                    {e.v > 1 ? <small className="of-muted"> v{e.v}</small> : null}
                  </td>
                  <td>{hhmm(e.createdAt)}</td>
                  <td>
                    {e.memberName} <small className="of-muted">{e.memberId}</small>
                  </td>
                  <td>{kindLabel(e.kind)}</td>
                  <td>{modeLabel(e.mode)}</td>
                  <td style={{ textAlign: 'right' }}>{rupees(e.amount)}</td>
                  <td>
                    <span className={`of-status ${e.status}`}>{STATUS[e.status]}</span>
                    {e.receiptNo ? <small className="of-muted"> · {e.receiptNo}</small> : null}
                    {e.voidReason ? <small className="of-muted"> · {e.voidReason}</small> : null}
                  </td>
                  <td className="of-no-print">
                    {e.status === 'draft' && (
                      <button type="button" className="of-btn small" onClick={() => act('daybook/check', { id: e.id })}>
                        Checked
                      </button>
                    )}
                    {['draft', 'checked'].includes(e.status) && (
                      <button
                        type="button"
                        className="of-btn small"
                        onClick={() => {
                          const a = window.prompt(`New amount for ${e.id} (₹)`, String(e.amount));
                          if (a && /^\d{1,7}$/.test(a.trim())) act('daybook/edit', { id: e.id, amount: Number(a.trim()) }, (r) => `${r.entry.id} is now v${r.entry.v}.`);
                        }}
                      >
                        Edit
                      </button>
                    )}
                    {!['void', 'in_books'].includes(e.status) && (
                      <button
                        type="button"
                        className="of-btn small"
                        onClick={() => {
                          const why = window.prompt(`Why void ${e.id}? (required)`);
                          if (why && why.trim()) act('daybook/void', { id: e.id, reason: why.trim() }, (r) => `${r.entry.id} is void.`);
                        }}
                      >
                        Void
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!d.entries.length && (
                <tr>
                  <td colSpan={8} className="of-muted">
                    No entries yet today. Use the counter slip.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="of-muted of-foot-note">Append-only: edits make a new version, a void needs a reason, nothing is ever deleted · kept on this office PC</p>
      </section>
      <section className="of-card of-no-print">
        <h2>End of day · Secretary approval</h2>
        <div className="of-kv">
          <span>Cash recorded in the day book</span>
          <b>{rupees(d.cashRecorded)}</b>
        </div>
        {d.tally && (
          <div className="of-kv">
            <span>Last count</span>
            <span>
              {rupees(d.tally.counted)} counted by {d.tally.staff} at {hhmm(d.tally.ts)}
            </span>
          </div>
        )}
        <CashCount onUse={(total) => setCounted(String(total))} />
        <div className="of-slip-grid">
          <label className="of-field">
            <span>Cash counted (₹)</span>
            <input type="text" inputMode="numeric" value={counted} onChange={(e) => setCounted(e.target.value.replace(/\D/g, ''))} />
          </label>
          <label className="of-field">
            <span>Secretary</span>
            <select value={sec} onChange={(e) => setSec(e.target.value)}>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="of-field">
            <span>Her staff PIN</span>
            <input type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          </label>
        </div>
        {diff !== null && <p className={diff === 0 ? 'of-ok' : 'of-err'}>{diff === 0 ? 'Cash tallies.' : `Difference ${diff > 0 ? '+' : '−'}${rupees(Math.abs(diff))}. Count again or note why.`}</p>}
        <div className="of-row">
          <button type="button" className="of-btn primary" disabled={!/^\d+$/.test(counted) || pin.length < 4} onClick={() => act('daybook/approve', { counted: Number(counted), secretaryId: sec, pin }, (r) => (setPin(''), `${r.approved} checked entries approved.`))}>
            Approve the day
          </button>
          {d.societyLedger && (
            <button type="button" className="of-btn" disabled={!approved.length} onClick={() => act('daybook/push', {}, (r) => `${r.posted} entries posted in SocietyLedger (demo of a vendor import).`)}>
              Push to SocietyLedger (demo of a vendor import)
            </button>
          )}
        </div>
        <p className="of-muted">Approved entries are matched against the books on the next read: found → “In books” (with the receipt no.); not found after the next business day → “Flagged”. When an entry is in the books, that member alone gets “your payment is in the books” in her app.</p>
        {msg && <p className="of-ok">{msg}</p>}
        {err && <p className="of-err">{err}</p>}
      </section>
    </>
  );
}

const NOTE_ROWS = ['500', '200', '100', '50', '20', '10'];

/** H2 / O-CASH-01: count the cash by voice. Saves nothing; "Use this count" fills Cash counted. */
function CashCount({ onUse }) {
  const [open, setOpen] = useState(false);
  const [c, setC] = useState(null);
  const [err, setErr] = useState('');
  const hear = async (text) => {
    setErr('');
    try {
      const r = await office('cash/parse', { text, rows: c?.rows || {} });
      setC(r);
      if (r.cleared) say('Cleared. Start the count again.');
      else if (r.heard) say(r.readBack);
      else say('Say a note and how many, like five hundred times twenty.');
    } catch (e) {
      setErr(e.message);
    }
  };
  if (!open) {
    return (
      <div className="of-row">
        <button type="button" className="of-btn" onClick={() => setOpen(true)}>
          <Icon name="mic" /> Count by voice
        </button>
      </div>
    );
  }
  const rows = c?.rows || {};
  const last = new Set(c?.last || []);
  return (
    <div className="of-cash">
      <VoiceBar onSubmit={hear} placeholder="“500 times 20”, “അഞ്ഞൂറിന്റെ ഇരുപത്”, “पाँच सौ के बीस”, “coins 85”, “clear”" />
      <div className="of-table">
        <table>
          <thead>
            <tr>
              <th scope="col">Note</th>
              <th scope="col" style={{ textAlign: 'right' }}>How many</th>
              <th scope="col" style={{ textAlign: 'right' }}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {NOTE_ROWS.map((n) => (
              <tr key={n} className={last.has(n) ? 'of-just-heard' : ''}>
                <td>₹{n}</td>
                <td style={{ textAlign: 'right' }}>{rows[n] ?? '—'}</td>
                <td style={{ textAlign: 'right' }}>{rows[n] ? rupees(Number(n) * rows[n]) : '—'}</td>
              </tr>
            ))}
            <tr className={last.has('coins') ? 'of-just-heard' : ''}>
              <td>Coins</td>
              <td />
              <td style={{ textAlign: 'right' }}>{rows.coins ? rupees(rows.coins) : '—'}</td>
            </tr>
            <tr>
              <th scope="row" style={{ textAlign: 'left' }}>Total</th>
              <td />
              <th style={{ textAlign: 'right' }}>{rupees(c?.total || 0)}</th>
            </tr>
          </tbody>
        </table>
      </div>
      {c && <p className={c.verdict.status === 'match' ? 'of-ok' : 'of-err'}>{c.verdict.text} (day book cash {rupees(c.recorded)})</p>}
      {err && <p className="of-err">{err}</p>}
      <div className="of-row">
        <button type="button" className="of-btn primary" disabled={!c?.total} onClick={() => onUse(c.total)}>
          Use this count
        </button>
        <button type="button" className="of-btn" onClick={() => (c ? hear('clear') : null)}>
          Clear
        </button>
        <button type="button" className="of-btn" onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
      <p className="of-muted">Counted here on this office PC only. Using the count fills “Cash counted”; the Secretary still approves the day with her PIN.</p>
    </div>
  );
}
