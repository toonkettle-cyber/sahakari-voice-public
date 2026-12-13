// B9.7 (S-M12a) voice guide — once per member per device, Skip always there, replay from S-M10.
// The guide speaks its own text (slow by default for Malayalam societies); after it the screens are quiet.
// S-M12b (try hold-to-hear) and S-M12c (guided first question) are cut (B cut order).
import { useEffect } from 'react';
import { Icon, Button, TextButton } from './ui.jsx';
import { speak, stopSpeaking, ratePref, chooseSpeechRate } from './speech.js';
import { usePref } from './prefs.js';

export default function Onboarding({ t, lang, onDone }) {
  const [chosen] = usePref('speechRate');
  const rate = ratePref(chosen, lang); // F5: slow by default for Malayalam societies, normal otherwise
  const setRate = chooseSpeechRate;
  const sayGuide = () => speak({ textLocal: `${t('guide.title')}. ${t('guide.body')} ${t('guide.holdA')} ${t('guide.holdB')} ${t('guide.holdC')}`, textEn: `${t.en('guide.title')}. ${t.en('guide.body')}`, lang }).catch(() => {});
  useEffect(() => {
    sayGuide();
    return () => stopSpeaking();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rate]);
  const done = () => {
    stopSpeaking();
    onDone();
  };
  const speeds = [
    ['slow', t('menu.slow')],
    ['normal', t('menu.normal')],
  ];
  return (
    <section className="sv-guide" role="dialog" aria-modal="true" aria-label={t('guide.title')}>
      <div className="sv-guide-top">
        <TextButton onClick={done}>{t('guide.skip')}</TextButton>
      </div>
      <div className="sv-guide-body">
        <span className="sv-guide-icon">
          <Icon name="speaker" size={32} />
        </span>
        <h1>{t('guide.title')}</h1>
        <p className="sv-lead">{t('guide.body')}</p>
        <div className="sv-card sv-guide-tips">
          <p>
            <Icon name="help" size={22} /> <span>
              {t('guide.holdA')} <b>{t('guide.holdB')}</b> {t('guide.holdC')}
            </span>
          </p>
          <p>
            <Icon name="replay" size={22} /> <span>{t('guide.replay')}</span>
          </p>
        </div>
        <p className="sv-section">{t('menu.speed')}</p>
        <div className="sv-speed" role="radiogroup" aria-label={t('menu.speed')}>
          {speeds.map(([v, label]) => (
            <button key={v} type="button" role="radio" aria-checked={rate === v} className={rate === v ? 'is-on' : ''} onClick={() => setRate(v)}>
              <span>{label}</span>
              {rate === v && <Icon name="check" size={22} />}
            </button>
          ))}
        </div>
        <Button className="sv-btn-block" onClick={done}>
          {t('guide.start')}
        </Button>
        <p className="sv-note">{t('guide.once')}</p>
      </div>
    </section>
  );
}
