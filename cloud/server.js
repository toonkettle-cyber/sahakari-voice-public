import { createCloud } from './app.js';
import { sttMode } from './stt.js';
import { ttsMode, speechStatus } from './tts.js';
import { aiStatus } from './outbound.js';

const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || '0.0.0.0';
const cloud = createCloud();
const addr = await cloud.listen(port, host);
console.log(`[cloud] listening on http://${addr.address}:${addr.port}  (bridges connect to ws://<host>:${addr.port}/bridge)`);
console.log(`[cloud] ${aiStatus(process.env).label}`); // L5: never the key
console.log(`[cloud] cache key: ${process.env.CACHE_KEY ? 'set' : 'dev default (set CACHE_KEY outside the demo)'}`);
console.log(`[cloud] speech-to-text: ${sttMode().provider} (${sttMode().status}); text-to-speech: ${ttsMode().provider} (${ttsMode().status}) -> ${speechStatus().label}`);
if (process.env.DEMO_PUBLIC === '1') console.log('[cloud] admin: open (DEMO_PUBLIC=1, guarded: toggles revert, Reset demo, enrollment off)');
else if (process.env.ADMIN_PASSWORD_HASH) console.log('[cloud] admin: password required (ADMIN_PASSWORD_HASH)');
else if (process.env.ADMIN_PASSWORD) console.log('[cloud] admin: password required (ADMIN_PASSWORD)');
else console.warn('[cloud] WARNING: ADMIN_PASSWORD(_HASH) not set: /admin has no login. Keep port 8080 bound to localhost (docker-compose does).');
console.log(`[cloud] IVR: ${process.env.IVR_PROVIDER_KEY ? 'provider key set' : 'key not set (simulator mode)'}`);

const shutdown = async () => {
  await cloud.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
