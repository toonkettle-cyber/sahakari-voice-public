// Channel-agnostic core. The member app and the IVR both call answerQuery();
// neither channel builds answer text on its own.
//
// answerQuery({ societyId, memberId, intent, channel })
//   -> { intent, lang, textLocal, textEn, textMl (ml societies only), numbers, source, asOf, outcome }
// lang is the society's language (tenant.lang: ml | hi); textLocal is the answer in it.
//
// source:
//   live     - the bridge read the legacy store just now
//   snapshot - STANDARD Bridge Box on its own UPS, answering from its closing snapshot
//   cache    - bridge offline, RESILIENT tenant: minimal encrypted cloud cache (24h TTL)
//   offline  - bridge offline and nothing usable: STRICT office-hours message
//   none     - not answered (unknown society/member, rate limited, or something the cache can't hold)
//
// Rate limits (10/hour per member, 20/hour per phone) are enforced here, so the app and the IVR
// share one counter. A refused query is audited with outcome RATE_LIMITED and never reaches the bridge.

import { QUERY_TYPES, CHANNELS, CACHE_INTENTS, DERIVED_INTENTS, isValidMemberId } from '@sahakari/shared';
import { LANG, fill, formatInr, formatDate, formatMonthYear, freshnessPhrase, istDate, localized } from './lang.js';
import { whatIfExtra, explainChange } from './derived.js';
import { checkedStage, askedStage, sourceStage, composedStage } from './trace.js';

const isDerived = (intent) => typeof intent === 'string' && Object.hasOwn(DERIVED_INTENTS, intent);

/**
 * Derived intents: { text, numbers } from the summary of the base query (see derived.js).
 * params: { amount, monthly } for WHAT_IF_EXTRA.
 */
export function renderDerived(intent, s, lang, { amount = null, monthly = false } = {}, nameOverride, today) {
  const D = LANG[lang].derived;
  const name = nameOverride || s.name;
  if (intent === 'EXPLAIN_CHANGE') {
    const e = explainChange(s);
    const v = { name, date: formatDate(e.date, lang), amount: formatInr(e.amount), before: formatInr(e.before), after: formatInr(e.after) };
    return { text: fill(D[`EXPLAIN_${e.kind}`], v), numbers: e, key: `derived.EXPLAIN_${e.kind}` };
  }
  // WHAT_IF_EXTRA
  const w = whatIfExtra(s, amount, { monthly, today });
  const v = { name, extra: formatInr(w.extra) };
  v.how = fill(w.monthly ? D.WHATIF_MONTHLY : D.WHATIF_ONCE, v);
  let key = `WHATIF_${w.kind}`;
  if (w.kind === 'RESULT') {
    Object.assign(v, { newEnd: formatMonthYear(w.newEnd, lang), baseEnd: formatMonthYear(w.baseEnd, lang), monthsSaved: w.monthsSaved, interestSaved: formatInr(w.interestSaved) });
    if (w.baseMonths === null) key = 'WHATIF_RESULT_NOBASE';
  }
  let text = fill(D[key], v);
  if (['RESULT', 'CLOSES_NOW'].includes(w.kind)) text += ' ' + D.estimate;
  // B9.5 (S-M14): the loan figures the estimate used, so the card's ± ₹500 stepper re-runs the same
  // whatIfExtra() on the phone with no new query.
  const loan = { loanOutstanding: s.loanOutstanding, emi: s.emi, rate: s.rate, nextDue: s.nextDue };
  return { text, numbers: { whatIf: w, loan, today }, key: `derived.${key}` };
}

export class AnswerInputError extends Error {
  constructor(field) {
    super(`invalid ${field}`);
    this.code = 'BAD_INPUT';
    this.field = field;
  }
}

const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));

// What each intent exposes. The app/IVR only ever see these numbers, not the whole summary.
function pickNumbers(intent, s) {
  switch (intent) {
    case 'GET_LOAN':
      // B9.4: next due, rate and the (optional) instalment counts feed the loan-journey card. A cached
      // answer has only loanOutstanding (+ nextDue): the rest is simply left out.
      return defined({ loanOutstanding: s.loanOutstanding, emi: s.emi, nextDue: s.nextDue, rate: s.rate, instalmentsTotal: s.instalmentsTotal, instalmentsPaid: s.instalmentsPaid });
    case 'GET_SAVINGS':
      return { savings: s.savings };
    case 'GET_NEXT_DUE':
      return s.emi === undefined ? { nextDue: s.nextDue } : { nextDue: s.nextDue, emi: s.emi };
    case 'GET_INTEREST':
      return { rate: s.rate };
    case 'GET_RECENT_TXNS':
      return { lastTxns: s.lastTxns.map(({ date, kind, amount }) => ({ date, kind, amount })) };
  }
}

const vars = (s, lang) => ({
  name: s.name,
  loanOutstanding: formatInr(s.loanOutstanding),
  savings: formatInr(s.savings),
  emi: formatInr(s.emi),
  rate: String(s.rate),
  nextDue: formatDate(s.nextDue, lang),
});

/** The lang-file key renderAnswer uses (shown in the answer trace). */
export const answerKey = (intent, s) => (intent === 'GET_RECENT_TXNS' && !s.lastTxns?.length ? 'answers.GET_RECENT_TXNS_NONE' : `answers.${intent}`);

export function renderAnswer(intent, s, lang, nameOverride) {
  const L = LANG[lang];
  const v = vars(s, lang);
  if (nameOverride) v.name = nameOverride;
  if (intent === 'GET_RECENT_TXNS') {
    if (!s.lastTxns.length) return fill(L.answers.GET_RECENT_TXNS_NONE, v);
    v.txns = s.lastTxns.map((t) => fill(L.txn[t.kind], { date: formatDate(t.date, lang), amount: formatInr(t.amount) })).join(', ');
  }
  return fill(L.answers[intent], v);
}

/** Cache answers: only the cached fields, no name (the cache never holds one). */
export function renderCacheAnswer(intent, c, lang) {
  return fill(LANG[lang].cacheAnswers[intent], vars(c, lang));
}

const withFreshness = (text, source, asOf, nowMs, lang) => {
  const f = freshnessPhrase(source, asOf, nowMs, lang);
  return f ? `${text} ${f}` : text;
};

function errorAnswer(code, lang = 'ml') {
  const key = LANG.ml.errors[code] ? code : 'ERROR';
  return localized(lang, (l) => LANG[l].errors[key]);
}

/**
 * rateLimiter - optional { take({ societyId, memberId, phone }) -> { ok } } (see rateLimit.js)
 * nameFor     - optional (societyId, memberId) -> { nameEn } so English answers use the English name
 *               (the legacy ledger only holds the Malayalam one)
 */
export function createAnswerQuery({ hub, tenants, audit, cache = null, timeoutMs = 2500, now = () => Date.now(), rateLimiter = null, nameFor = () => null }) {
  /** RESILIENT tenants keep the minimal fields of every member who was answered. */
  function remember(tenant, memberId, s) {
    if (cache && tenant.mode === 'RESILIENT') cache.put(tenant.societyId, memberId, s);
  }

  function fromCache(tenant, memberId, intent, nowMs) {
    if (!cache || tenant.mode !== 'RESILIENT') return null;
    const c = cache.get(tenant.societyId, memberId);
    if (!c) return null;
    if (!CACHE_INTENTS.includes(intent)) return { ...errorAnswer('NOT_IN_CACHE', tenant.lang), numbers: {}, source: 'none', asOf: null, outcome: 'NOT_IN_CACHE', key: 'errors.NOT_IN_CACHE' };
    return {
      ...localized(tenant.lang, (l) => withFreshness(renderCacheAnswer(intent, c, l), 'cache', c.asOf, nowMs, l)),
      numbers: pickNumbers(intent, c),
      source: 'cache',
      asOf: c.asOf,
      outcome: 'OK',
      key: `cacheAnswers.${intent}`,
    };
  }

  /**
   * trace (optional): true -> the result carries trace stages checked, asked, source, composed
   * (see trace.js). The trace is for the asker only: it is never passed to the audit log.
   */
  return async function answerQuery({ societyId, memberId, intent, channel, phone = null, params = {}, trace = false }) {
    if (!QUERY_TYPES.includes(intent) && !isDerived(intent)) throw new AnswerInputError('intent');
    const derived = isDerived(intent);
    const baseQuery = derived ? DERIVED_INTENTS[intent] : intent; // only allowlisted queries reach the bridge
    if (!CHANNELS.includes(channel)) throw new AnswerInputError('channel');
    if (!isValidMemberId(memberId)) throw new AnswerInputError('memberId');
    if (typeof societyId !== 'string' || !societyId) throw new AnswerInputError('societyId');

    const t0 = now();
    const tenant = tenants.get(societyId);
    let result;
    const stages = [];
    let tAsk = t0;
    if (!tenant) {
      result = { ...errorAnswer('UNKNOWN_SOCIETY'), numbers: {}, source: 'none', asOf: null, outcome: 'UNKNOWN_SOCIETY' };
    } else if (rateLimiter && !rateLimiter.take({ societyId, memberId, phone }).ok) {
      result = { ...errorAnswer('RATE_LIMITED', tenant.lang), numbers: {}, source: 'none', asOf: null, outcome: 'RATE_LIMITED', key: 'errors.RATE_LIMITED' };
      if (trace) stages.push(checkedStage(tenant.lang, { limited: true }, now() - t0));
    } else {
      if (trace) stages.push(checkedStage(tenant.lang, { remaining: rateLimiter ? rateLimiter.remaining({ societyId, memberId, phone }) : null }, now() - t0));
      tAsk = now();
      try {
        const { summary: s, source } = await hub.request(societyId, baseQuery, memberId, { timeoutMs });
        const nowMs = now();
        const nameEn = nameFor(societyId, memberId)?.nameEn;
        const today = istDate(nowMs);
        const nameIn = (l) => (l === 'en' ? nameEn : null); // the ledger holds the local-language name
        const render = (l) => (derived ? renderDerived(intent, s, l, params, nameIn(l), today).text : renderAnswer(intent, s, l, nameIn(l)));
        const en = derived ? renderDerived(intent, s, 'en', params, null, today) : null;
        const numbers = derived ? en.numbers : pickNumbers(intent, s);
        result = {
          ...localized(tenant.lang, (l) => withFreshness(render(l), source, s.asOf, nowMs, l)),
          numbers,
          source,
          asOf: s.asOf,
          outcome: 'OK',
          key: derived ? en.key : answerKey(intent, s),
        };
        remember(tenant, memberId, s);
      } catch (e) {
        const code = e.code || 'ERROR';
        if (code === 'OFFLINE' || code === 'TIMEOUT') {
          // Bridge unreachable: tenant mode decides.
          result = fromCache(tenant, memberId, intent, now()) || { ...errorAnswer('OFFLINE', tenant.lang), numbers: {}, source: 'offline', asOf: null, outcome: code, key: 'errors.OFFLINE' };
        } else {
          result = { ...errorAnswer(code, tenant.lang), numbers: {}, source: 'none', asOf: null, outcome: code, key: `errors.${LANG.ml.errors[code] ? code : 'ERROR'}` };
        }
      }
      if (trace) {
        const tSrc = now();
        stages.push(askedStage(tenant.lang, { query: baseQuery, tenant, status: hub.status?.(societyId) }, tSrc - tAsk));
        stages.push(sourceStage(tenant.lang, { source: result.source, asOf: result.asOf, nowMs: tSrc }));
      }
    }
    const { key = 'errors.ERROR', ...out } = result;
    if (trace && tenant) stages.push(composedStage(tenant.lang, { key }));

    audit.add({
      societyId,
      memberId,
      phone,
      channel,
      intent,
      source: result.source,
      latencyMs: now() - t0,
      outcome: result.outcome,
    });
    return { intent, ...out, ...(trace ? { trace: stages } : {}) };
  };
}
