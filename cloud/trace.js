// "How Sahakari answered" (S-M11, S-P1): an optional, step-by-step trace of one answer.
//
//   trace: [{ stage, label, labelEn, detail, detailEn, ms }]
//   stages: heard -> understood -> checked -> asked -> source -> composed -> total
//
// Rules: the trace holds no balances and no figure the answer does not already show (only
// intent names, counts of questions left, timings and where the figures came from). It is
// returned to the asker only and is never written to the audit log. Off by default in
// production: sent when DEMO_PUBLIC=1 or when the request asks for it (trace: true).
import { LANG, fill, formatTime, formatAge } from './lang.js';

export const TRACE_STAGES = Object.freeze(['heard', 'understood', 'checked', 'asked', 'source', 'composed', 'total']);

const T = (l) => LANG[l].trace;

/** One stage. detail(l) -> text in language l ('' allowed). */
export function traceStage(lang, stage, detail, ms = 0) {
  return { stage, label: T(lang).stages[stage], labelEn: T('en').stages[stage], detail: detail(lang), detailEn: detail('en'), ms: Math.max(0, Math.round(ms)) };
}

export const intentName = (l, intent) => T(l).intentName[intent] || intent;

/**
 * The real source of the figures, e.g. "SocietyLedger on the office PC, via Bridge (LITE)".
 * tenant.ledgerUrl set = the society runs our SocietyLedger demo app; otherwise the bridge's
 * adapter kind (sqlview | csv), or the tier's usual adapter while the bridge is offline.
 */
export function sourceName(l, tenant, status = {}) {
  const N = T(l).sourceName;
  const tier = tenant?.tier === 'STANDARD' ? 'STANDARD' : 'LITE';
  const adapter = status.adapter || (tier === 'STANDARD' ? 'sqlview' : 'csv');
  const what = tenant?.ledgerUrl ? N.ledger : N[adapter] || N.csv;
  return `${what} ${T(l).place[tier]}`;
}

export function heardStage(lang, { text, recLang, digit }, ms = 0) {
  return traceStage(
    lang,
    'heard',
    (l) => (digit != null ? fill(T(l).detail.heardKey, { digit }) : fill(T(l).detail.heard, { text, recLang: T(l).recLang[recLang] || T(l).recLang.typed })),
    ms,
  );
}

const PROVIDER_NAME = { sarvam: 'Sarvam', subq: 'SubQ' };

/**
 * L3: llm (optional) = { provider, latencyMs, redacted, fellBackTo: 'subq'|'keywords'|null, blocked }
 * - which model answered, how long it took, how many values Shadow Guard hid (a count, never the
 * values), and "fell back to: …" when it did. Never the transcript sent, never a key.
 */
export function understoodStage(lang, { intents = [], confidence = 0, method = 'keyword', llm = null }, ms = 0) {
  return traceStage(
    lang,
    'understood',
    (l) => {
      const D = T(l).detail;
      const m = T(l).method[method] || method;
      let line;
      if (!intents.length) line = fill(D.notUnderstood, { method: m });
      else if (intents.length > 1) line = fill(D.compound, { intents: intents.map((i) => intentName(l, i)).join(' + '), method: m });
      else line = fill(D.understood, { intents: intents.map((i) => intentName(l, i)).join(' + '), confidence: Number(confidence || 0).toFixed(2), method: m });
      if (!llm) return line;
      const extra = [];
      if (llm.blocked) extra.push(fill(D.guardBlocked, { rule: llm.blocked }));
      if (llm.provider) extra.push(fill(D.model, { provider: PROVIDER_NAME[llm.provider] || llm.provider, ms: Math.max(0, Math.round(llm.latencyMs || 0)), redacted: Number(llm.redacted) || 0 }));
      if (llm.fellBackTo) extra.push(fill(D.fellBack, { to: llm.fellBackTo === 'keywords' ? D.fellBackKeywords : PROVIDER_NAME[llm.fellBackTo] || llm.fellBackTo }));
      return [line, ...extra].join(' · ');
    },
    ms,
  );
}

/** remaining: { member, phone } (numbers or Infinity) | null when no limiter; limited = refused. */
export function checkedStage(lang, { remaining = null, limited = false }, ms = 0) {
  return traceStage(
    lang,
    'checked',
    (l) => {
      const D = T(l).detail;
      if (limited) return D.checkedLimited;
      if (!remaining || !Number.isFinite(remaining.member)) return D.checkedNoLimit;
      return fill(D.checked, { member: remaining.member, phone: Number.isFinite(remaining.phone) ? remaining.phone : '—' });
    },
    ms,
  );
}

export function askedStage(lang, { query, tenant, status }, ms = 0) {
  return traceStage(
    lang,
    'asked',
    (l) => {
      const D = T(l).detail;
      if (!query) return D.askedNone;
      const online = Boolean(status?.online);
      const internet = status?.sim?.internet || (online ? 'broadband' : 'offline');
      return fill(D.asked, { query, sourceName: sourceName(l, tenant, status), bridge: T(l).bridge[online ? 'online' : 'offline'], internet: T(l).internet[internet] || internet });
    },
    ms,
  );
}

export function sourceStage(lang, { source, asOf, nowMs }, ms = 0) {
  return traceStage(
    lang,
    'source',
    (l) => {
      const S = T(l).source;
      if (source === 'snapshot' && asOf) return fill(S.snapshot, { time: formatTime(asOf, l) });
      if (source === 'cache' && asOf) return fill(S.cache, { age: formatAge(asOf, nowMs, l) });
      return S[source] || S.none;
    },
    ms,
  );
}

export function composedStage(lang, { key }, ms = 0) {
  return traceStage(lang, 'composed', (l) => fill(T(l).detail.composed, { lang: T(l).langName[lang] || lang, key }), ms);
}

export function totalStage(lang, ms) {
  return traceStage(lang, 'total', (l) => fill(T(l).detail.total, { ms: Math.max(0, Math.round(ms)) }), ms);
}
