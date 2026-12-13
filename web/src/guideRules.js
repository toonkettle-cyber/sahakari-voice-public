// Judge-guide rules (public demo), pure so they are testable without a browser.

// ---- English mode (J2) -------------------------------------------------------------------------
/** Speech-recognition language: en-IN in English mode, else the member's language. */
export const listenLang = (answerLang, memberLang = 'ml') => (answerLang === 'en' ? 'en-IN' : `${memberLang}-IN`);

/**
 * What to speak for a reply: in English mode the English line (with an English voice); otherwise
 * the member's language. The screen always shows both lines either way.
 */
export function speechFor(reply, answerLang, memberLang = 'ml') {
  if (answerLang === 'en' && reply.textEn) return { textLocal: reply.textEn, textEn: reply.textEn, lang: 'en' };
  return { ...reply, lang: memberLang };
}

/** English "Try saying" chips. Each must be understood by the keyword intent (tested). */
export const ENGLISH_CHIPS = Object.freeze([
  { text: 'What is my loan balance?', intent: 'GET_LOAN' },
  { text: 'When is my next instalment?', intent: 'GET_NEXT_DUE' },
  { text: 'What is my interest rate?', intent: 'GET_INTEREST' },
  { text: 'Show my last transactions', intent: 'GET_RECENT_TXNS' },
  { text: 'Why did my loan balance go down?', intent: 'EXPLAIN_CHANGE' },
  { text: 'If I pay 1000 extra every month, when will my loan finish?', intent: 'WHAT_IF_EXTRA' },
  { text: "That's all", intent: 'END' },
]);

// ---- /phone guide (J3, P2, P3) -----------------------------------------------------------------
export const PHONE_STEPS = Object.freeze([
  'Choose “This phone belongs to…” — try the Society C shared phone (Hindi) or Society B (Malayalam).',
  'Press green to give a missed call. It is free: the society calls back.',
  'When it rings, press green to answer.',
  'Who is calling? Press 1 for the first name, 2 for the second.',
  'Type that member’s PIN on the keypad (it is never spoken).',
  'Menu: 1 loan balance · 2 savings · 3 next due · 4 interest · 5 recent transactions · 9 repeat · 0 menu · red ends the call.',
]);

/** Index (0-5) of the step to highlight for an IVR call view (null = before any call). */
export function phoneStep(call) {
  if (!call || call.ended) return 1;
  switch (call.state) {
    case 'missed_call':
      return 1;
    case 'ringing':
      return 2;
    case 'member_pick':
      return 3;
    case 'pin':
      return 4;
    default:
      return 5; // inbox, menu, lookup, answer
  }
}

/** Members on the selected phone, in IVR picker order, from the demo phone book. */
export const cheatSheetFor = (phoneBook, societyId, phone) => phoneBook?.find((p) => p.societyId === societyId && p.phone === phone)?.members || [];

const MENU_KEYS = '1 = loan balance · 2 = savings · 3 = next due · 4 = interest · 5 = recent transactions · 9 = repeat · 0 = menu · red = end the call';

/** The "Press now:" line for the current call state (English). */
export function pressNow(call, members = []) {
  if (!call || call.ended) return 'Green = give the society a missed call (free).';
  switch (call.state) {
    case 'missed_call':
      return 'Nothing yet — the society calls you back in about 2 seconds.';
    case 'ringing':
      return 'Green = answer the call.';
    case 'member_pick':
      return members.length ? members.map((m) => `${m.key} = ${m.nameEn}`).join(' · ') : 'Press the number for your name.';
    case 'pin': {
      const m = members.find((x) => x.nameEn === call.member?.nameEn);
      return m ? `Type ${m.nameEn}’s PIN ${m.pin} on the keypad.` : 'Type your 4-digit PIN on the keypad.';
    }
    case 'inbox':
      return '1 = hear the society’s message · 0 = go to the menu';
    case 'lookup':
      return 'Wait — looking it up live in the society’s records.';
    default:
      return MENU_KEYS; // menu, answer
  }
}
