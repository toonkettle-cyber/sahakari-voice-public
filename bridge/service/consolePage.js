// The console page, kept as strings so the single executable needs no extra files.
// Malayalam first, English beneath. One script, served from /console.js (CSP: self only).

export const CONSOLE_HTML = `<!DOCTYPE html>
<html lang="ml"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="console-token" content="__TOKEN__">
<title>സഹകാരി ബ്രിഡ്ജ് · Sahakari Bridge</title>
<style>
*{box-sizing:border-box}
body{margin:0;font:18px/1.5 "Nirmala UI","Segoe UI",sans-serif;background:#f3f5f4;color:#111}
header{background:#0f5132;color:#fff;padding:14px 20px}
header h1{margin:0;font-size:24px}header p{margin:2px 0 0;opacity:.9;font-size:15px}
main{max-width:760px;margin:18px auto;padding:0 14px}
.card{background:#fff;border:2px solid #c9d3ce;border-radius:10px;padding:16px 18px;margin-bottom:14px}
.light{display:flex;align-items:center;gap:14px}
.dot{width:34px;height:34px;border-radius:50%;flex:none;border:3px solid rgba(0,0,0,.15)}
.connected .dot{background:#1a9e4b}.reconnecting .dot{background:#e0a100}.offline .dot,.stopped .dot{background:#c62828}.waiting .dot{background:#8a8f8c}
.light b{font-size:24px;display:block}.light span{color:#444}
.en{display:block;color:#555;font-size:15px}
dl{display:grid;grid-template-columns:max-content 1fr;gap:8px 18px;margin:0}
dt{font-weight:bold}dd{margin:0;word-break:break-word}
.tier{display:inline-block;border:2px solid #0f5132;color:#0f5132;font-weight:bold;padding:0 8px;border-radius:6px;font-size:15px}
button{font:inherit;font-weight:bold;padding:10px 16px;border-radius:8px;border:2px solid #0f5132;background:#0f5132;color:#fff;cursor:pointer}
button.secondary{background:#fff;color:#0f5132}
button.danger{background:#a61b1b;border-color:#a61b1b}
input{font:inherit;padding:8px 10px;border:2px solid #666;border-radius:8px;width:100%;max-width:320px}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:10px}
.msg{margin-top:10px;font-weight:bold}.msg.ok{color:#0f6b34}.msg.err{color:#a61b1b}
.problem{background:#fff4e5;border-color:#e0a100}
details summary{cursor:pointer;color:#333;margin-top:8px}
footer{max-width:760px;margin:0 auto 24px;padding:0 14px;color:#555;font-size:14px}
code{font-family:Consolas,monospace;background:#eef1ef;padding:1px 5px;border-radius:4px}
</style><script src="/console.js" defer></script></head>
<body>
<header><h1>സഹകാരി ബ്രിഡ്ജ് <small style="font-weight:normal">Sahakari Bridge</small></h1>
<p>ഈ കമ്പ്യൂട്ടറിലെ രേഖകൾ വായിക്കാൻ മാത്രം · Reads this PC's records, read-only, outbound only</p></header>
<main>
<section class="card"><div id="light" class="light waiting"><div class="dot" aria-hidden="true"></div>
<div><b id="stateMl">…</b><span id="stateEn">Loading…</span></div></div></section>
<section id="problem" class="card problem" hidden></section>
<section class="card"><dl>
<dt>സംഘം<span class="en">Society</span></dt><dd id="society">—</dd>
<dt>തരം<span class="en">Tier</span></dt><dd id="tier">—</dd>
<dt>ഇന്റർനെറ്റ്<span class="en">Internet</span></dt><dd id="internet">—</dd>
<dt>അവസാനം പുതുക്കിയത്<span class="en">Last sync</span></dt><dd id="sync">—</dd>
<dt>എക്സ്പോർട്ട് ഫയൽ<span class="en">Export file seen</span></dt><dd id="files">—</dd>
<dt>അംഗങ്ങൾ<span class="en">Members loaded</span></dt><dd id="members">—</dd>
<dt>ക്ലൗഡ്<span class="en">Cloud</span></dt><dd id="cloud">—</dd>
<dt>ജോടിയാക്കൽ കോഡ്<span class="en">Pairing token</span></dt><dd id="token">—</dd>
</dl></section>
<section class="card">
<div class="row"><button id="test" type="button">കണക്ഷൻ പരിശോധിക്കുക · Test connection</button></div>
<div id="testMsg" class="msg" role="status"></div>
<p style="margin-bottom:0">ലോഗ് ഫോൾഡർ · Logs folder: <code id="logs">—</code></p>
</section>
<section class="card">
<b>വീണ്ടും ജോടിയാക്കുക · Re-pair</b>
<span class="en">Paste the new pairing code from the Sahakari admin (looks like SKV-XXXX-XXXX).</span>
<div id="step1"><div class="row"><input id="code" autocomplete="off" spellcheck="false" placeholder="SKV-XXXX-XXXX" maxlength="20"><button id="next" type="button" class="secondary">തുടരുക · Next</button></div>
<details><summary>Advanced: cloud address</summary><div class="row"><input id="cloudUrl" placeholder="https://… (leave empty to keep the current one)"></div></details></div>
<div id="step2" hidden><p id="confirmText"></p><div class="row"><button id="confirm" type="button" class="danger">ശരി, വീണ്ടും ജോടിയാക്കുക · Yes, re-pair this PC</button><button id="cancel" type="button" class="secondary">വേണ്ട · Cancel</button></div></div>
<div id="pairMsg" class="msg" role="status"></div>
</section>
</main>
<footer>Sahakari Bridge <span id="version"></span> · Only this computer can open this page.</footer>
</body></html>`;

export const CONSOLE_JS = `(() => {
  const token = document.querySelector('meta[name="console-token"]').content;
  const $ = (id) => document.getElementById(id);
  const STATES = {
    connected: ['ബന്ധിപ്പിച്ചിരിക്കുന്നു', 'Connected'],
    reconnecting: ['വീണ്ടും ബന്ധിപ്പിക്കുന്നു…', 'Reconnecting…'],
    offline: ['ഓഫ്‌ലൈൻ', 'Offline'],
    waiting: ['ഡാറ്റയ്ക്കായി കാത്തിരിക്കുന്നു', 'Waiting for the society data'],
    stopped: ['നിർത്തി', 'Stopped'],
  };
  const TIERS = { LITE: 'LITE · ഈ ഓഫീസ് കമ്പ്യൂട്ടറിൽ (no hardware)', STANDARD: 'STANDARD · ബ്രിഡ്ജ് ബോക്സ് (Bridge Box)' };
  const NET = { broadband: 'ബ്രോഡ്ബാൻഡ് · Broadband', '4g': '4G', offline: 'ഇല്ല · Offline' };
  const when = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');
  const post = async (path, body) => {
    const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-console-token': token }, body: JSON.stringify(body || {}) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Failed');
    return j;
  };
  const msg = (el, text, ok) => { el.textContent = text; el.className = 'msg ' + (ok ? 'ok' : 'err'); };

  async function refresh() {
    let s;
    try { s = await (await fetch('/api/status')).json(); } catch { s = { state: 'stopped' }; }
    const [ml, en] = STATES[s.state] || STATES.stopped;
    $('light').className = 'light ' + s.state;
    $('stateMl').textContent = ml;
    $('stateEn').textContent = en;
    $('problem').hidden = !s.problem;
    $('problem').textContent = s.problem || '';
    if (!s.societyId) return;
    $('society').textContent = (s.societyName ? s.societyName + ' · ' : '') + 'ID ' + s.societyId;
    $('tier').textContent = TIERS[s.tier] || s.tier;
    $('internet').textContent = NET[s.internet] || '—';
    $('sync').textContent = when(s.lastSyncAt);
    $('files').textContent = s.adapter === 'csv'
      ? s.exportFiles.map((f) => f.name + ': ' + (f.modifiedAt ? when(f.modifiedAt) : 'ഇല്ല · not found')).join(' · ') + ' (' + s.exportFolder + ')'
      : 'SQL database (no export file)';
    $('members').textContent = s.members == null ? '—' : String(s.members);
    $('cloud').textContent = s.cloudHost;
    $('token').textContent = s.token;
    $('logs').textContent = s.logsDir;
    $('version').textContent = 'v' + s.version;
  }

  $('test').addEventListener('click', async () => {
    msg($('testMsg'), '…', true);
    try {
      const r = await post('/api/test');
      msg($('testMsg'), r.reachable ? 'ക്ലൗഡ് ലഭ്യമാണ് · Cloud reachable (' + r.ms + ' ms)' : 'ക്ലൗഡ് ലഭ്യമല്ല · Cloud not reachable: ' + (r.error || 'HTTP ' + r.httpStatus), r.reachable);
    } catch (e) { msg($('testMsg'), e.message, false); }
  });

  let confirmId = null;
  $('next').addEventListener('click', async () => {
    try {
      const r = await post('/api/repair/start', { code: $('code').value, cloudUrl: $('cloudUrl').value });
      confirmId = r.confirmId;
      $('confirmText').textContent = 'Use code ' + r.code + ' with ' + r.cloudHost + '? This PC will stop answering for its current society and connect with the new code.';
      $('step1').hidden = true; $('step2').hidden = false; $('pairMsg').textContent = '';
    } catch (e) { msg($('pairMsg'), e.message, false); }
  });
  $('cancel').addEventListener('click', () => { confirmId = null; $('step1').hidden = false; $('step2').hidden = true; });
  $('confirm').addEventListener('click', async () => {
    $('confirm').disabled = true;
    try {
      const r = await post('/api/repair/confirm', { confirmId });
      msg($('pairMsg'), 'ജോടിയാക്കി · Paired with ' + (r.societyName || r.societyId), true);
      $('code').value = '';
    } catch (e) { msg($('pairMsg'), e.message, false); }
    $('confirm').disabled = false; confirmId = null; $('step1').hidden = false; $('step2').hidden = true;
    refresh();
  });

  refresh();
  setInterval(refresh, 2000);
})();`;
