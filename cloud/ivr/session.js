// One IVR call as a pure state machine, driven by events. It knows nothing about HTTP, browsers
// or telephony providers: the /phone simulator and (later) /ivr/webhook both feed it events and
// render/speak what it returns.
//
//   MISSED_CALL  member gives the society number a missed call (she pays nothing)
//   ANSWER       member picks up the society's call-back
//   DTMF {digit} a key on the keypad: '0'-'9', '*', '#'
//   HANGUP       red button / line dropped, from any state
//
// idle -> missed_call -(callback timer)-> ringing -ANSWER-> unregistered -> end
//                                                        \-> member_pick -> pin -> menu <-> answer ... -> end
//
// Answers come ONLY from answerQuery({ ..., channel: 'ivr' }). Every word comes from /lang/*.json.
// The PIN is collected only as DTMF digits, shown masked and never spoken back.
import { LANG, fill } from '../lang.js';
import { heardStage, understoodStage, totalStage } from '../trace.js';

export const RING_DELAY_MS = 2000;
export const RING_TIMEOUT_MS = 30000;
export const MENU = Object.freeze({ 1: 'GET_LOAN', 2: 'GET_SAVINGS', 3: 'GET_NEXT_DUE', 4: 'GET_INTEREST', 5: 'GET_RECENT_TXNS' });
const PIN_LENGTH = 4;

// A prompt is { lang, local, en } in the society's language (ml | hi) plus English; Malayalam
// societies also keep the older `ml` field (= local).
const prompter = (lang) => {
  const mk = (fn) => ({ lang, local: fn(lang), ...(lang === 'ml' ? { ml: fn('ml') } : {}), en: fn('en') });
  return {
    mk,
    both: (key, vars = {}) => mk((l) => fill(LANG[l].ivr[key], vars)),
    join: (...parts) => mk((l) => parts.map((p) => (l === 'en' ? p.en : p.local)).join(' ')),
  };
};

/**
 * createIvrSession({ society, callerId, identity, answerQuery, timers, ringDelayMs, onChange })
 *   society  - tenant record { societyId, nameMl, nameEn }
 *   identity - phone_links store (membersForPhone / isLocked / checkPin / member)
 *   timers   - { setTimeout, clearTimeout } (injectable for fake-timer tests)
 *   onChange - called after the timer moves the call on by itself (callback ring, no answer)
 */
// inbox (optional): { unread(societyId, memberId) -> [{ id, text, textEn }], heard(societyId, memberId, id) } —
// after the PIN: "You have 1 message from your society. Press 1 to hear it."
// trace (optional): true -> keep the "Behind the call" trace of the last answer (S-P1) in view().lastTrace.
export function createIvrSession({ society, callerId, identity, answerQuery, timers = globalThis, ringDelayMs = RING_DELAY_MS, ringTimeoutMs = RING_TIMEOUT_MS, onChange = () => {}, inbox = null, trace = false, now = () => Date.now() }) {
  const { societyId } = society;
  const lang = society.lang || 'ml';
  const { mk, both, join } = prompter(lang);
  const s = {
    state: 'idle',
    prompt: null, // { ml, en } — spoken and shown as a caption
    seq: 0, // bumps every time there is something new to speak
    pin: '',
    household: [],
    member: null, // { memberId, nameMl, nameEn } once picked
    lastAnswer: null, // { ml, en } for "9 = hear again"
    lastTrace: null, // trace stages of the last answer (only when trace is on)
    endReason: null,
  };
  let timer = null;
  let busy = false;

  const clear = () => {
    if (timer) timers.clearTimeout(timer);
    timer = null;
  };
  const say = (prompt) => {
    s.prompt = prompt;
    s.seq += 1;
  };
  const go = (state, prompt) => {
    s.state = state;
    if (prompt) say(prompt);
  };
  const end = (reason, prompt) => {
    clear();
    s.endReason = reason;
    s.pin = '';
    go('end', prompt || null);
  };
  const menuPrompt = () => both('menu');

  function startPin(m) {
    s.member = m;
    s.pin = '';
    if (identity.isLocked(societyId, m.memberId)) return end('LOCKED', both('locked'));
    go('pin', both('pin', { name: m.nameMl }));
    // English line uses the English name
    s.prompt = mk((l) => fill(LANG[l].ivr.pin, { name: l === 'en' ? m.nameEn : m.nameMl }));
  }

  function onAnswer() {
    clear();
    s.household = identity.membersForPhone(societyId, callerId);
    if (!s.household.length) return end('UNREGISTERED', both('unregistered'));
    const welcome = mk((l) => fill(LANG[l].ivr.welcome, { society: l === 'en' ? society.nameEn : society.nameMl }));
    if (s.household.length === 1) {
      startPin(s.household[0]);
      return say(join(welcome, s.prompt));
    }
    // Shared family phone: "who is calling?" first; the PIN is then checked against that member only.
    const pick = {
      ...mk((l) => s.household.map((m, i) => fill(LANG[l].ivr.pickOne, { name: l === 'en' ? m.nameEn : m.nameMl, n: i + 1 })).join('. ') + '.'),
    };
    go('member_pick', join(welcome, pick));
  }

  async function onPinDigit(d) {
    if (!/^\d$/.test(d)) {
      if (d === '*') s.pin = ''; // * clears what was typed
      return;
    }
    s.pin += d;
    if (s.pin.length < PIN_LENGTH) return;
    const pin = s.pin;
    s.pin = '';
    const r = await identity.checkPin(societyId, s.member.memberId, pin, 'ivr');
    if (s.state === 'end') return; // hung up while checking
    if (r.ok) {
      const unread = inbox?.unread(societyId, s.member.memberId) || [];
      if (unread.length) return go('inbox', both('inbox', { n: unread.length }));
      return go('menu', menuPrompt());
    }
    if (r.reason === 'LOCKED') return end('LOCKED', both('locked'));
    say(both('pinWrong', { left: r.attemptsLeft }));
  }

  async function ask(intent, digit) {
    go('lookup');
    const t0 = now();
    const a = await answerQuery({ societyId, memberId: s.member.memberId, intent, channel: 'ivr', phone: callerId, trace });
    if (s.state === 'end') return; // hung up while the bridge was answering
    if (trace) s.lastTrace = [heardStage(lang, { digit }), understoodStage(lang, { intents: [intent], confidence: 1, method: 'keypad' }), ...(a.trace || []), totalStage(lang, now() - t0)];
    if (a.outcome === 'OK') {
      s.lastAnswer = { local: a.textLocal ?? a.textMl, en: a.textEn };
      return go('answer', join(s.lastAnswer, both('footer')));
    }
    // Not answered (e.g. STRICT society offline): say why, then straight back to the menu.
    s.lastAnswer = null;
    go('menu', join({ local: a.textLocal ?? a.textMl, en: a.textEn }, menuPrompt()));
  }

  /** 1 = hear the society's messages (each marked heard), anything else = straight to the menu. */
  function onInboxDigit(d) {
    if (d !== '1') return go('menu', menuPrompt());
    const items = inbox?.unread(societyId, s.member.memberId) || [];
    for (const it of items) inbox.heard(societyId, s.member.memberId, it.id);
    const msgs = mk((l) => items.map((it) => (l === 'en' ? it.textEn || it.text : it.text)).join(' '));
    return go('menu', join(msgs, menuPrompt()));
  }

  async function onMenuDigit(d) {
    if (MENU[d]) return ask(MENU[d], d);
    if (d === '0') return go('menu', menuPrompt());
    if (d === '9') {
      if (s.state === 'answer' && s.lastAnswer) return say(join(s.lastAnswer, both('footer')));
      return say(menuPrompt());
    }
    say(join(both('invalidKey'), menuPrompt()));
  }

  async function handle(ev) {
    const type = ev?.type;
    if (type === 'HANGUP') {
      if (s.state !== 'end') end('HANGUP', s.state === 'idle' || s.state === 'missed_call' ? null : both('goodbye'));
      return;
    }
    switch (s.state) {
      case 'idle':
        if (type === 'MISSED_CALL') {
          go('missed_call', both('missedCall'));
          timer = timers.setTimeout(() => {
            timer = null;
            if (s.state !== 'missed_call') return;
            go('ringing', mk((l) => fill(LANG[l].ivr.ringing, { society: l === 'en' ? society.nameEn : society.nameMl })));
            timer = timers.setTimeout(() => {
              timer = null;
              if (s.state === 'ringing') end('NO_ANSWER', both('noAnswer'));
              onChange();
            }, ringTimeoutMs);
            onChange();
          }, ringDelayMs);
        }
        return;
      case 'ringing':
        if (type === 'ANSWER') onAnswer();
        return;
      case 'member_pick': {
        if (type !== 'DTMF') return;
        const m = s.household[Number(ev.digit) - 1];
        if (/^\d$/.test(ev.digit) && m) return startPin(m);
        if (ev.digit === '9' || ev.digit === '0') return say(s.prompt); // repeat the picker
        return;
      }
      case 'pin':
        if (type === 'DTMF') return onPinDigit(String(ev.digit));
        return;
      case 'inbox':
        if (type === 'DTMF') return onInboxDigit(String(ev.digit));
        return;
      case 'menu':
      case 'answer':
        if (type === 'DTMF') return onMenuDigit(String(ev.digit));
        return;
      default: // missed_call, lookup, end: keys do nothing
    }
  }

  return {
    /** Feed one event; resolves to the new view. Events that arrive while a lookup is running are ignored (except HANGUP). */
    async send(ev) {
      if (busy && ev?.type !== 'HANGUP') return this.view();
      busy = true;
      try {
        await handle(ev);
      } finally {
        busy = false;
      }
      return this.view();
    },
    view() {
      return {
        societyId,
        lang,
        callerId,
        state: s.state,
        prompt: s.prompt,
        seq: s.seq,
        pinLength: s.state === 'pin' ? s.pin.length : 0,
        member: s.member && s.state !== 'member_pick' ? { nameMl: s.member.nameMl, nameEn: s.member.nameEn } : null,
        ended: s.state === 'end',
        endReason: s.endReason,
        ...(trace ? { lastTrace: s.lastTrace } : {}),
      };
    },
    get ended() {
      return s.state === 'end';
    },
    dispose: clear,
  };
}
