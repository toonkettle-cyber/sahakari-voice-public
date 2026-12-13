// "Different vendor, same bridge": each accounting package names its export columns its own way.
// A profile maps the vendor's column names onto the adapter's canonical names, and says how the
// vendor writes dates. The adapter and the clerk use the canonical names only.
//
//   standard - Society B's package (Kerala): MEMBER_CODE, NAME_ML, ..., dates DD-MM-YYYY
//   gomti    - Society C's package (Uttar Pradesh), Hindi transliterated headers, dates DD.MM.YYYY

// LOAN_TENURE (instalments sanctioned) is optional: an export without it still reads (B9.4).
export const CANONICAL_MEMBER = ['MEMBER_CODE', 'NAME_ML', 'NAME_EN', 'MOBILE', 'SB_ACCOUNT', 'SB_BALANCE', 'LOAN_ACCOUNT', 'EMI', 'INT_RATE', 'NEXT_DUE', 'LOAN_TENURE'];
export const CANONICAL_LOAN = ['MEMBER_CODE', 'LOAN_ACCOUNT', 'TXN_DATE', 'PARTICULARS', 'DEBIT', 'CREDIT'];

const identity = (cols) => Object.fromEntries(cols.map((c) => [c, c]));

export const CSV_PROFILES = Object.freeze({
  standard: {
    member: identity(CANONICAL_MEMBER),
    loan: identity(CANONICAL_LOAN),
    dateSep: '-',
    counterNarration: 'EMI recd at counter',
  },
  gomti: {
    member: {
      MEMBER_CODE: 'SADASYA_KOD',
      NAME_ML: 'NAAM_HINDI', // the "local-language name" column
      NAME_EN: 'NAAM_ANGREZI',
      MOBILE: 'MOBILE_NO',
      SB_ACCOUNT: 'BACHAT_KHATA',
      SB_BALANCE: 'BACHAT_SHESH',
      LOAN_ACCOUNT: 'RIN_KHATA',
      EMI: 'MASIK_KISHT',
      INT_RATE: 'BYAJ_DAR',
      NEXT_DUE: 'AGLI_KISHT_TITHI',
      LOAN_TENURE: 'KUL_KISHT', // total instalments
    },
    loan: {
      MEMBER_CODE: 'SADASYA_KOD',
      LOAN_ACCOUNT: 'RIN_KHATA',
      TXN_DATE: 'TITHI',
      PARTICULARS: 'VIVARAN',
      DEBIT: 'NAAM', // naam = debit, jama = credit (Hindi book-keeping)
      CREDIT: 'JAMA',
    },
    dateSep: '.',
    counterNarration: 'Kisht jama (counter)',
  },
});

export function csvProfile(name = 'standard') {
  const p = CSV_PROFILES[name];
  if (!p) throw new Error(`unknown CSV profile "${name}" (${Object.keys(CSV_PROFILES).join(' | ')})`);
  return p;
}

/** Vendor-keyed records -> canonical-keyed records. */
export function toCanonical(rows, map) {
  const pairs = Object.entries(map);
  return rows.map((r) => Object.fromEntries(pairs.map(([canon, vendor]) => [canon, r[vendor] ?? ''])));
}
