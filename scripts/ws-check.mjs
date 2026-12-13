// Checks that a bridge WebSocket gets through the HTTPS proxy (Coolify's Traefik) to the cloud.
// It sends a HELLO with a made-up token: a working path answers by closing with 4001 (bad pairing
// token) - proof that the upgrade reached the cloud - and nothing is paired or changed.
//
//   node scripts/ws-check.mjs https://sahakari.example        (or wss://sahakari.example/bridge)
const arg = process.argv[2];
if (!arg) {
  console.error('usage: node scripts/ws-check.mjs <https://domain | wss://domain/bridge>');
  process.exit(4);
}
const u = new URL(/^[a-z]+:\/\//i.test(arg) ? arg : `https://${arg}`);
if (u.protocol === 'https:' || u.protocol === 'http:') {
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  u.pathname = '/bridge';
}
const t0 = Date.now();
const ws = new WebSocket(u.href);
const done = (ok, msg) => {
  console.log(`${ok ? 'OK' : 'FAIL'}: ${msg} (${Date.now() - t0} ms, ${u.href})`);
  process.exit(ok ? 0 : 1);
};
const timer = setTimeout(() => done(false, 'no answer in 10 s'), 10000);
ws.addEventListener('open', () => ws.send(JSON.stringify({ type: 'hello', societyId: 'A', token: 'ws-check-not-a-real-token', tier: 'STANDARD', adapter: 'check', role: 'data' })));
ws.addEventListener('close', (e) => {
  clearTimeout(timer);
  if (e.code === 4001) done(true, 'WebSocket upgrade reached the cloud (it rejected the test token, as expected)');
  else done(false, `closed with code ${e.code} ${e.reason || ''}`);
});
ws.addEventListener('error', () => {
  clearTimeout(timer);
  setTimeout(() => done(false, 'connection failed (proxy, TLS or DNS)'), 50);
});
