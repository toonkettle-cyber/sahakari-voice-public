// S-M11 "How it was found" (v5-trace) / S-P1 "Behind the call": the answer trace as a numbered
// timeline. The server builds every word (lang/*.json); this only draws it. No figures beyond the
// answer's own. Opened from the answer card's "എങ്ങനെ കണ്ടെത്തി?" text button.
import { localFor, LANG_EN, fill } from './strings.js';

const secs = (ms) => (Math.round(ms / 100) / 10).toFixed(1);

/** steps: [{ stage, label, labelEn, detail, detailEn, ms }]; english: show the English line too. */
export function TraceTimeline({ steps, english = true, lang = 'ml' }) {
  const V = (lang === 'en' ? LANG_EN : localFor(lang)).v5.trace;
  const shown = steps.filter((s) => s.stage !== 'total');
  return (
    <ol className="sv-trace-list">
      {shown.map((s, i) => (
        <li key={`${s.stage}-${i}`} className={`sv-trace-step trace-${s.stage}`}>
          <span className="sv-trace-n" aria-hidden="true">
            {i + 1}
          </span>
          <span className="sv-trace-text">
            <span className="sv-trace-head">
              <b>{s.label}</b>
              {s.ms >= 50 && <span className="sv-trace-ms">{fill(V.sec, { s: secs(s.ms) })}</span>}
            </span>
            {s.detail && <span className="sv-trace-detail">{s.detail}</span>}
            {english && s.labelEn !== s.label && (
              <span className="sv-trace-en" lang="en">
                {s.labelEn}
                {s.detailEn ? ` — ${s.detailEn}` : ''}
              </span>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** The opened trace under an answer: total time, the steps, and the principle line. */
export default function Trace({ steps, lang = 'ml', english = false }) {
  if (!steps?.length) return null;
  const V = (lang === 'en' ? LANG_EN : localFor(lang)).v5.trace;
  const total = steps.find((s) => s.stage === 'total');
  return (
    <section className="sv-trace" aria-label={V.title}>
      <div className="sv-trace-top">
        <b>{V.title}</b>
        {total && <span className="sv-trace-total">{fill(V.total, { s: secs(total.ms) })}</span>}
      </div>
      <TraceTimeline steps={steps} english={english} lang={lang} />
      <p className="sv-trace-principle">{V.principle}</p>
    </section>
  );
}
