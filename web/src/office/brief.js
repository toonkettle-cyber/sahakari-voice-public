// H1 — spoken morning brief (S-O0, O-BRIEF-01). Pure helpers so the template and the once-per-day rule are
// testable in node. The spoken part carries counts and totals only: no member names, no member numbers.

const fill = (t, v) => t.replace(/\{(\w+)\}/g, (all, k) => (k in v ? String(v[k]) : all));
const inr = (n) => Number(n || 0).toLocaleString('en-IN');

/**
 * @param {object} data  /api/office/brief answer
 * @param {object} tpl   the "brief" block of a lang file (ml / hi / en)
 * @returns {string} the brief in that language (well under 60 s spoken)
 */
export function briefText(data, tpl) {
  const likely = data.likely.length;
  const parts = [fill(tpl.greeting, { first: data.staff.first })];
  parts.push(likely ? fill(tpl.counter, { likely }) : tpl.counterNone);
  parts.push(
    data.overdue.count
      ? fill(tpl.overdue, {
          overdue: data.overdue.count,
          overdueTotal: inr(data.overdue.total),
        })
      : tpl.overdueNone,
  );
  parts.push(data.open.count ? fill(tpl.open, { open: data.open.count }) : tpl.openNone);
  return parts.join(' ');
}

/** Local and English lines, as shown under the Play button. */
export function briefLines(data, langs, local = 'ml') {
  return {
    local: briefText(data, (langs[local] || langs.en).brief),
    en: briefText(data, langs.en.brief),
    lang: local,
  };
}

/**
 * Play the brief once per staff member per day, after she unlocks. Returns true the first time only.
 * @param {{getItem(k:string):string|null, setItem(k:string,v:string):void}} store  localStorage or a stand-in
 */
export function firstPlayToday(store, staffId, date) {
  const key = `office-brief:${staffId}`;
  try {
    if (store.getItem(key) === date) return false;
    store.setItem(key, date);
  } catch {
    /* no storage: play it, the Play button repeats it anyway */
  }
  return true;
}
