// What left the office (S-O10, O-OUT-01): the auditor's page. One row per answer the bridge sent to the
// cloud, from the bridge's own log on this PC — no amounts, no names. Print for the Registrar, export CSV.
import { useEffect, useState } from 'react';
import { Icon } from '../ui.jsx';
import { office, dmy, hhmm } from './api.js';

const csv = (rows) =>
  ['time,what,member,query,fields,source', ...rows.map((r) => [r.ts, r.kind, r.memberMasked, r.queryType, r.fields, r.source].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))].join('\r\n');

export function OutPage() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    const load = () =>
      office('out')
        .then(setD)
        .catch((e) => setErr(e.message));
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);
  if (!d) return err ? <p className="of-err">{err}</p> : null;
  const exportCsv = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv(d.latest)], { type: 'text/csv' }));
    a.download = `what-left-the-office-${d.date}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const c = d.counters;
  return (
    <div className="of-print-area of-out">
      <div className="of-row">
        <div className="of-stat">
          <span>Answers sent today</span>
          <b>{c.answers}</b>
          <span>one member, her own figures{c.receipts ? ` · ${c.receipts} receipt-ready messages` : ''}</span>
        </div>
        <div className="of-stat">
          <span>Member lists sent</span>
          <b>{c.lists}</b>
          <span>{d.why.lists}</span>
        </div>
        <div className="of-stat">
          <span>Ledgers / day-book entries sent</span>
          <b>{c.ledgers}</b>
          <span>{d.why.ledgers}</span>
        </div>
        <div className="of-stat">
          <span>Balances kept in the cloud</span>
          <b>{c.cloudBalances === 'saved' ? 'Saved figures' : 0}</b>
          <span>{d.why.cloudBalances}</span>
        </div>
      </div>
      <p className="of-muted">
        Why these are 0: see the trust-boundary table (docs/design/02, B2 and B3). The bridge answers only the member allowlist ({d.allowlist.join(', ')}) for the cloud.
      </p>
      <section className="of-card">
        <h2>How one answer travels</h2>
        <ol className="of-travel">
          <li>
            <b>Society records</b>
            <span>accounts software on this PC</span>
          </li>
          <li>
            <b>Bridge, read-only</b>
            <span>one allowlisted question, one member</span>
          </li>
          <li>
            <b>Cloud passes it on</b>
            <span>keeps no ledgers, audit without amounts</span>
          </li>
          <li>
            <b>Member’s phone</b>
            <span>her own answer only</span>
          </li>
        </ol>
      </section>
      <section className="of-card">
        <div className="of-member-head">
          <h2>Latest 50 rows · {dmy(d.date)}</h2>
          <div className="of-row of-no-print">
            <button type="button" className="of-btn small" onClick={() => window.print()}>
              <Icon name="list" size={18} />
              Print for the Registrar
            </button>
            <button type="button" className="of-btn small" onClick={exportCsv}>
              Export CSV
            </button>
          </div>
        </div>
        <div className="of-table">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>What left</th>
                <th>Member</th>
                <th>Question</th>
                <th style={{ textAlign: 'right' }}>Numbers / dates</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {d.latest.map((r, i) => (
                <tr key={i}>
                  <td>
                    {dmy(r.ts.slice(0, 10))} {hhmm(r.ts)}
                  </td>
                  <td>{r.kind === 'answer' ? 'Answer to her app / call' : r.kind === 'receipt' ? 'Receipt-ready message' : 'Closing snapshot'}</td>
                  <td>{r.memberMasked}</td>
                  <td>{r.queryType}</td>
                  <td style={{ textAlign: 'right' }}>{r.fields}</td>
                  <td>{r.source}</td>
                </tr>
              ))}
              {!d.latest.length && (
                <tr>
                  <td colSpan={6} className="of-muted">
                    Nothing has left this office yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="of-muted of-foot-note">Kept on this office PC for 90 days · no amounts, no names · written by the bridge as it sends each answer</p>
      </section>
    </div>
  );
}
