// G1: printable "test members" card for judges (/operator/card, operator login only).
// Three phones + PINs per society, from the fictional demo seed. Plain HTML; print with Ctrl+P.
import { demoPhoneBook } from './demo.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const spaced = (p) => `${p.slice(0, 5)} ${p.slice(5)}`;

/** -> [{ societyId, nameEn, nameLocal, lang, phones: [{ phone, shared, members: [...] }] }]: the shared phone first, then the next two. */
export function cardRows(tenants, perSociety = 3) {
  const book = demoPhoneBook();
  return tenants.list().map((t) => {
    const mine = book.filter((p) => p.societyId === t.societyId);
    const ordered = [...mine.filter((p) => p.members.length > 1), ...mine.filter((p) => p.members.length === 1)];
    return { societyId: t.societyId, nameEn: t.nameEn, nameLocal: t.nameMl, lang: t.lang || 'ml', phones: ordered.slice(0, perSociety).map((p) => ({ phone: p.phone, shared: p.members.length > 1, members: p.members })) };
  });
}

export function renderCard(tenants) {
  const rows = cardRows(tenants);
  const block = (s) => `
  <section>
    <h2>${esc(s.nameEn)}${s.nameLocal && s.nameLocal !== s.nameEn ? ` <span lang="${esc(s.lang)}">${esc(s.nameLocal)}</span>` : ''}</h2>
    <table>
      <thead><tr><th>Phone</th><th>Member</th><th>PIN</th></tr></thead>
      <tbody>${s.phones
        .map((p) =>
          p.members
            .map(
              (m, i) => `<tr>${i === 0 ? `<td rowspan="${p.members.length}" class="ph">${esc(spaced(p.phone))}${p.shared ? '<br><small>shared family phone: pick who you are</small>' : ''}</td>` : ''}<td><span lang="${esc(s.lang)}">${esc(m.nameLocal)}</span><br><small>${m.nameEn !== m.nameLocal ? esc(m.nameEn) : ''}${m.featurePhone ? ' · feature phone (missed call)' : ''}</small></td><td class="pin">${esc(m.pin)}</td></tr>`,
            )
            .join(''),
        )
        .join('')}</tbody>
    </table>
  </section>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sahakari Voice · test members</title>
<style>
  body{margin:24px;font:15px/1.45 Roboto,'Noto Sans Malayalam','Noto Sans Devanagari',system-ui,sans-serif;color:#18201C}
  h1{font-size:22px;font-weight:500;margin:0 0 4px} p{margin:0 0 16px;color:#4A5550}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px}
  section{border:1px solid #D5DDD9;border-radius:16px;padding:14px;break-inside:avoid}
  h2{font-size:16px;font-weight:600;margin:0 0 8px} h2 span{display:block;font-weight:500;color:#4A5550}
  table{border-collapse:collapse;width:100%} th{text-align:left;font-size:12px;color:#4A5550;padding:4px 6px;border-bottom:1px solid #D5DDD9}
  td{padding:6px;border-bottom:1px solid #E4EAE6;vertical-align:top} .ph,.pin{font-variant-numeric:tabular-nums;white-space:nowrap} .pin{font-size:18px;font-weight:700}
  small{color:#4A5550} button{min-height:44px;padding:0 18px;border-radius:12px;border:0;background:#1F6B4F;color:#fff;font:inherit;cursor:pointer;margin-bottom:16px}
  @media print{button{display:none} body{margin:8mm}}
</style></head>
<body>
  <h1>Sahakari Voice · test members</h1>
  <p>Fictional members for testing. Open the app, choose the society, say or type the phone number, then type the PIN on the keypad. Every answer comes from the society's own (demo) records.</p>
  <button type="button" onclick="window.print()">Print</button>
  <div class="grid">${rows.map(block).join('')}</div>
</body></html>`;
}
