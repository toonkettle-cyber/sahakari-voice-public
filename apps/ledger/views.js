// SocietyLedger HTML (server-rendered). Our own plain clerk layout: no vendor names, layouts,
// colours or field labels copied from any real product. Every page carries the DEMO banner.
import { KINDS } from './store.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const rs = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const maskPhone = (p) => (p ? `••••••${String(p).slice(-4)}` : '—');
const clock = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const KIND_LABEL = { [KINDS.LOAN_REPAYMENT]: 'Loan repayment', [KINDS.SAVINGS_DEPOSIT]: 'Savings deposit' };

export const BANNER = 'DEMO — fictional software, fictional society, fictional data';

const CSS = `
*{box-sizing:border-box}
body{margin:0;font:16px/1.45 Tahoma,Verdana,"Segoe UI",sans-serif;color:#111;background:#eef0f2}
.demo{background:#b00020;color:#fff;text-align:center;font-weight:bold;padding:6px;letter-spacing:.02em}
header.top{background:#1d3b2a;color:#fff;padding:10px 16px;display:flex;flex-wrap:wrap;gap:8px 24px;align-items:baseline}
header.top .brand{font-size:20px;font-weight:bold}
header.top .soc{opacity:.9}
header.top .day{margin-left:auto}
.badge{display:inline-block;padding:1px 8px;border:2px solid currentColor;font-weight:bold;font-size:13px}
.open{color:#0a6b2e;background:#e4f5e9}.closed{color:#8a1c00;background:#fde8e2}
nav{background:#d9dee3;border-bottom:2px solid #9aa5ae;padding:0 12px}
nav a{display:inline-block;padding:9px 14px;color:#111;text-decoration:none;font-weight:bold}
nav a.on{background:#fff;border:2px solid #9aa5ae;border-bottom-color:#fff;margin-bottom:-2px}
main{max-width:1060px;margin:16px auto;background:#fff;border:2px solid #9aa5ae;padding:16px 20px}
h1{font-size:22px;margin:0 0 12px}
table{border-collapse:collapse;width:100%}
th,td{border:1px solid #9aa5ae;padding:6px 8px;text-align:left}
th{background:#e7eaed}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
tr:nth-child(even) td{background:#f7f8f9}
a{color:#0b4a8a}
.ml{font-size:18px}
form.inline{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px}
label{font-weight:bold}
input,select,button{font:inherit;padding:6px 8px;border:2px solid #555}
button{background:#1d3b2a;color:#fff;border-color:#1d3b2a;cursor:pointer;font-weight:bold}
button.warn{background:#8a1c00;border-color:#8a1c00}
.grid{display:grid;grid-template-columns:max-content 1fr;gap:6px 16px;margin:0 0 16px}
.grid dt{font-weight:bold}.grid dd{margin:0}
.msg{padding:8px 12px;border:2px solid;margin:0 0 12px;font-weight:bold}
.msg.err{color:#8a1c00;background:#fde8e2}.msg.ok{color:#0a6b2e;background:#e4f5e9}
.muted{color:#555}
.receipt{font-family:"Courier New",monospace;max-width:420px;border:2px dashed #333;padding:16px;margin:0 auto 16px;background:#fffef6}
.receipt h2{text-align:center;font-size:18px;margin:0 0 4px}
.receipt .c{text-align:center}
.receipt .row{display:flex;justify-content:space-between;gap:12px}
.receipt .amt{font-size:22px;font-weight:bold}
.receipt .demo-stamp{border:2px solid #b00020;color:#b00020;text-align:center;font-weight:bold;margin-top:10px;padding:4px}
footer{max-width:1060px;margin:0 auto 24px;color:#444;font-size:14px;padding:0 4px}
@media print{nav,header.top,footer,.noprint{display:none}main{border:0}body{background:#fff}}
`;

export function layout({ title, active, ctx, body }) {
  const { society, day, mode, sourceNote } = ctx;
  const tab = (href, key, label) => `<a href="${href}"${active === key ? ' class="on"' : ''}>${label}</a>`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · SocietyLedger (demo)</title><style>${CSS}</style><script src="/static/ledger.js" defer></script></head>
<body>
<div class="demo" role="note">${BANNER}</div>
<header class="top"><span class="brand">SocietyLedger</span><span class="soc">${esc(society.nameEn)} · <span class="ml">${esc(society.nameMl)}</span></span>
<span class="day">Business date ${esc(day.today)} · <span class="badge ${day.open ? 'open' : 'closed'}">${day.open ? 'DAY OPEN' : 'DAY CLOSED'}</span></span></header>
<nav>${tab('/members', 'members', 'Members')}${tab('/entry', 'entry', 'Counter entry')}${tab('/day', 'day', 'Day close')}</nav>
<main>${body}</main>
<footer>Mode: <b>${esc(mode)}</b> · ${esc(sourceNote)} · Sahakari reads these records only through its read-only Bridge.</footer>
</body></html>`;
}

export function membersPage({ members, q }) {
  const rows = members
    .map(
      (m) => `<tr><td><a href="/members/${esc(m.memberId)}">${esc(m.memberId)}</a></td><td><span class="ml">${esc(m.nameMl)}</span><br><span class="muted">${esc(m.nameEn)}</span></td>
<td>${esc(maskPhone(m.phone))}</td><td class="n">${rs(m.savings)}</td><td class="n">${rs(m.loanOutstanding)}</td><td>${esc(m.nextDue || '—')}</td>
<td><a href="/entry?member=${esc(m.memberId)}">Post entry</a></td></tr>`,
    )
    .join('\n');
  return `<h1>Members</h1>
<form class="inline" method="get" action="/members"><label for="q">Search</label>
<input id="q" name="q" value="${esc(q)}" placeholder="Member no., name or last 4 of phone" size="32"><button type="submit">Find</button>${q ? ' <a href="/members">Clear</a>' : ''}</form>
<table><thead><tr><th>Member no.</th><th>Name</th><th>Phone</th><th class="n">Savings</th><th class="n">Loan outstanding</th><th>Next due</th><th></th></tr></thead>
<tbody>${rows || '<tr><td colspan="7" class="muted">No member matches.</td></tr>'}</tbody></table>
<p class="muted">${members.length} member${members.length === 1 ? '' : 's'}.</p>`;
}

export function memberPage({ m, history }) {
  const rows = history
    .map((t) => `<tr><td>${esc(t.date)}</td><td>${esc(t.account)}</td><td>${esc(t.narration)}</td><td class="n">${t.debit ? rs(t.debit) : ''}</td><td class="n">${t.credit ? rs(t.credit) : ''}</td></tr>`)
    .join('\n');
  return `<h1>Member ${esc(m.memberId)} · <span class="ml">${esc(m.nameMl)}</span> <span class="muted">(${esc(m.nameEn)})</span></h1>
<dl class="grid">
<dt>Phone</dt><dd>${esc(maskPhone(m.phone))}</dd>
<dt>Savings account</dt><dd>${esc(m.sbAccount || '—')} · balance <b>${rs(m.savings)}</b></dd>
<dt>Loan account</dt><dd>${esc(m.loanAccount || '—')} · outstanding <b>${rs(m.loanOutstanding)}</b></dd>
<dt>Instalment</dt><dd>${rs(m.emi)} · interest ${esc(m.rate)}% p.a.</dd>
<dt>Next due</dt><dd>${esc(m.nextDue || '—')}</dd>
</dl>
<p><a href="/entry?member=${esc(m.memberId)}"><b>Post an entry for this member</b></a> · <a href="/members">Back to members</a></p>
<h2>Last ${history.length} transactions</h2>
<table><thead><tr><th>Date</th><th>Account</th><th>Particulars</th><th class="n">Debit</th><th class="n">Credit</th></tr></thead>
<tbody>${rows || '<tr><td colspan="5" class="muted">No transactions.</td></tr>'}</tbody></table>`;
}

export function entryPage({ members, memberId, kind, amount, error, day, csrf }) {
  const opts = members.map((m) => `<option value="${esc(m.memberId)}"${m.memberId === memberId ? ' selected' : ''}>${esc(m.memberId)} · ${esc(m.nameEn)} (${esc(m.nameMl)})</option>`).join('');
  const radio = (k) => `<label style="font-weight:normal"><input type="radio" name="kind" value="${k}"${kind === k ? ' checked' : ''}> ${KIND_LABEL[k]}</label>`;
  const closed = !day.open;
  return `<h1>Counter entry</h1>
${closed ? `<p class="msg err">The day is closed. No entries can be posted until the day is opened again (<a href="/day">Day close</a>).</p>` : ''}
${error ? `<p class="msg err">${esc(error)}</p>` : ''}
<form method="post" action="/entry">
<input type="hidden" name="_csrf" value="${esc(csrf)}">
<dl class="grid">
<dt><label for="member">Member</label></dt><dd><select id="member" name="memberId" required>${opts}</select></dd>
<dt>Entry type</dt><dd>${radio(KINDS.LOAN_REPAYMENT)}<br>${radio(KINDS.SAVINGS_DEPOSIT)}</dd>
<dt><label for="amount">Amount (₹)</label></dt><dd><input id="amount" name="amount" inputmode="numeric" pattern="[0-9]*" size="10" required value="${esc(amount)}"> <span class="muted">whole rupees</span></dd>
<dt>Date</dt><dd>${esc(day.today)} <span class="muted">(today, cannot be changed)</span></dd>
</dl>
<button type="submit"${closed ? ' disabled' : ''}>Post entry</button>
</form>`;
}

export function receiptPage({ e, m, society }) {
  const balLabel = e.kind === KINDS.LOAN_REPAYMENT ? 'Loan outstanding now' : 'Savings balance now';
  return `<div class="receipt">
<h2>${esc(society.nameEn)}</h2>
<div class="c ml">${esc(society.nameMl)}</div>
<div class="c">COUNTER RECEIPT</div>
<hr>
<div class="row"><span>Receipt no.</span><span>${esc(e.receiptNo)}</span></div>
<div class="row"><span>Date</span><span>${esc(e.date)} ${esc(new Date(e.postedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }))}</span></div>
<div class="row"><span>Member</span><span>${esc(e.memberId)} · ${esc(m?.nameEn || '')}</span></div>
<div class="row"><span>Towards</span><span>${KIND_LABEL[e.kind]}</span></div>
<hr>
<div class="row amt"><span>Amount</span><span>${rs(e.amount)}</span></div>
<div class="row"><span>${balLabel}</span><span>${rs(e.balanceAfter)}</span></div>
<hr>
<div class="c">Received at counter</div>
<div class="demo-stamp">DEMO RECEIPT — NOT VALID</div>
</div>
<p class="c noprint" style="text-align:center"><button type="button" data-print>Print</button> · <a href="/entry">Next entry</a> · <a href="/members/${esc(e.memberId)}">Member page</a></p>`;
}

export function dayPage({ day, totals, mode, lastExportAt, exportDir, csrf, notice }) {
  const t = totals;
  return `<h1>Day close</h1>
${notice ? `<p class="msg ok">${esc(notice)}</p>` : ''}
<dl class="grid">
<dt>Business date</dt><dd>${esc(day.today)}</dd>
<dt>Status</dt><dd><span class="badge ${day.open ? 'open' : 'closed'}">${day.open ? 'DAY OPEN' : 'DAY CLOSED'}</span>${!day.open && day.closedAt ? ` since ${esc(clock(day.closedAt))}` : ''}</dd>
<dt>Today's loan repayments</dt><dd>${t.LOAN_REPAYMENT.n} · ${rs(t.LOAN_REPAYMENT.total)}</dd>
<dt>Today's savings deposits</dt><dd>${t.SAVINGS_DEPOSIT.n} · ${rs(t.SAVINGS_DEPOSIT.total)}</dd>
${mode === 'csv' ? `<dt>Export folder</dt><dd>${esc(exportDir)}</dd><dt>Last export</dt><dd>${esc(clock(lastExportAt))}</dd>` : ''}
</dl>
<form method="post" action="${day.open ? '/day/close' : '/day/open'}">
<input type="hidden" name="_csrf" value="${esc(csrf)}">
${day.open ? `<button type="submit" class="warn">Close day</button> <span class="muted">Blocks new entries${mode === 'csv' ? ' and writes members.csv + loans.csv to the export folder' : ''}.</span>` : '<button type="submit">Open day</button> <span class="muted">Allows entries again.</span>'}
</form>`;
}

export function errorPage({ status, text }) {
  return `<h1>${esc(status)}</h1><p class="msg err">${esc(text)}</p><p><a href="/members">Back to members</a></p>`;
}
