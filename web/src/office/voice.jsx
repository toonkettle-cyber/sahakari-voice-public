// Office voice bar: mic (browser speech, second option) + a text field that Wispr Flow can dictate
// into ("Dictate with Wispr Flow, or type"). What the mic heard is shown as heard; the line under it
// says in English what the desk understood. Speech recognition is the browser's own; Sahakari sends
// nothing from here to the cloud.
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../ui.jsx';

const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
export const MIC_LANGS = [
  ['ml-IN', 'മലയാളം'],
  ['en-IN', 'English'],
  ['hi-IN', 'हिन्दी'],
];

/** Speak a short English line at the desk (lists are summaries, never rows). */
export function say(text, lang = 'en-IN') {
  try {
    if (!text || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    const v = window.speechSynthesis.getVoices().find((x) => x.lang === lang);
    if (v) u.voice = v;
    window.speechSynthesis.speak(u);
  } catch {
    /* no speech on this PC: the text is on screen */
  }
}

export function VoiceBar({ onSubmit, understood, placeholder = 'Dictate with Wispr Flow, or type', busy = false }) {
  const [text, setText] = useState('');
  const [heard, setHeard] = useState('');
  const [listening, setListening] = useState(false);
  const [lang, setLang] = useState(() => localStorage.getItem('office-mic-lang') || 'ml-IN');
  const rec = useRef(null);
  const input = useRef(null);

  useEffect(() => () => rec.current?.abort?.(), []);
  useEffect(() => localStorage.setItem('office-mic-lang', lang), [lang]);

  const submit = (t) => {
    const q = (t ?? text).trim();
    if (!q) return;
    onSubmit(q);
  };
  const mic = () => {
    if (!SR) {
      input.current?.focus();
      return;
    }
    if (listening) {
      rec.current?.stop();
      return;
    }
    const r = new SR();
    r.lang = lang;
    r.interimResults = true;
    r.maxAlternatives = 1;
    r.onresult = (e) => {
      const t = Array.from(e.results).map((x) => x[0].transcript).join(' ');
      setHeard(t);
      setText(t);
      if (e.results[e.results.length - 1].isFinal) submit(t);
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r;
    setHeard('');
    setListening(true);
    r.start();
  };

  return (
    <section className="of-card of-voice">
      <div className="of-voice-row">
        <button type="button" className={`op-mic${listening ? ' listening' : ''}`} onClick={mic} aria-label={listening ? 'Stop listening' : 'Speak'} title={SR ? 'Speak (browser speech)' : 'Browser speech is not available here — use Wispr Flow or type'}>
          <Icon name={listening ? 'close' : 'mic'} />
        </button>
        <form
          className="of-voice-form"
          onSubmit={(e) => {
            e.preventDefault();
            setHeard('');
            submit();
          }}
        >
          <input ref={input} type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
          <button type="submit" className="of-btn primary" disabled={busy || !text.trim()}>
            Ask
          </button>
        </form>
        <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Mic language" className="of-mic-lang">
          {MIC_LANGS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      {(heard || understood) && (
        <div className="of-heard">
          {heard && <span className="heard">{heard}</span>}
          {understood && <span className="understood">Understood: {understood}</span>}
        </div>
      )}
      <p className="of-muted">{listening ? 'Listening…' : 'Dictate with Wispr Flow, or type. The mic uses the browser’s own speech as a second option.'}</p>
    </section>
  );
}
