// S-M0 opening scene (M-OPEN-01) in the v5 direction: the mark, "Sahakari Voice", the tagline and
// "Talk to me in…" tiles in each language's own script. No orb (v5 removed it). The language is not
// chosen yet, so every line is English first with the society's language beneath; the English tile
// leads, full width. Logic: opening.js.
import { Mark } from './ui.jsx';
import { makeT } from './t.jsx';
import { LANGUAGE_TILES, openingLanguages } from './opening.js';

export default function Opening({ societies, error = false, lang = 'ml', onChoose }) {
  const t = makeT(lang);
  // Tiles once the societies are known (only enabled languages); if they never load, offer all three.
  const langs = societies ? openingLanguages(societies) : error ? ['en', 'ml', 'hi'] : [];
  const both = (k) => (
    <>
      <span lang="en">{t.en(k)}</span>
      {lang !== 'en' && (
        <span className="sv-opening-local" lang={lang}>
          {t(k)}
        </span>
      )}
    </>
  );
  return (
    <section className="sv-opening" aria-labelledby="sv-opening-name">
      <div className="sv-opening-head">
        <span className="sv-opening-mark">
          <Mark size={88} />
        </span>
        <h1 id="sv-opening-name" lang="en">
          {t('brand')}
        </h1>
        <p className="sv-opening-tagline">{both('opening.tagline')}</p>
      </div>
      <div className="sv-opening-pick">
        <h2>{both('opening.talkIn')}</h2>
        <div className="sv-opening-tiles" role="group" aria-label={t('opening.label')}>
          {langs.map((l) => (
            <button key={l} type="button" className={`sv-opening-tile${l === 'en' ? ' is-lead' : ''}`} lang={l} onClick={() => onChoose(l)}>
              <b>{LANGUAGE_TILES[l].name}</b>
              <span lang="en">{LANGUAGE_TILES[l].en}</span>
            </button>
          ))}
        </div>
        <p className="sv-opening-note">{both('opening.change')}</p>
      </div>
    </section>
  );
}
