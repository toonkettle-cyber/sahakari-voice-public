// B9.2 · v5 shell components (docs/design/04 § "Visual direction v5"): top app bar, list row,
// outlined answer card, modal bottom sheet, 68 px PIN keypad and the voice dock.
// Inline SVG only (24 px, 2 px stroke), no icon packs, no emoji.
import { useEffect, useRef } from 'react';

const P = { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false };
const svg = (d, size) => (
  <svg {...P} width={size || 24} height={size || 24}>
    {d}
  </svg>
);
const PATHS = {
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </>
  ),
  keyboard: (
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" />
    </>
  ),
  chevron: <path d="M9 6l6 6-6 6" />,
  back: <path d="M15 5l-7 7 7 7" />,
  loan: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" />,
  savings: (
    <>
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M3 10h18M16 15h2" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  percent: <path d="M19 5L5 19M7 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" />,
  speaker: <path d="M4 9v6h4l5 4V5L8 9H4zM16.5 8.5a5 5 0 0 1 0 7" />,
  replay: <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4" />,
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.5M12 17h.01" />
    </>
  ),
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />,
  logout: <path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9" />,
  users: <path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c.8-3.6 3.6-6 7-6s6.2 2.4 7 6M16 3.5a4 4 0 0 1 0 7.5M18 15c2 .8 3.4 3 4 6" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </>
  ),
  gauge: <path d="M4 18a8 8 0 1 1 16 0M12 18l4-6" />,
  quiet: <path d="M4 9v6h4l5 4V5L8 9H4zM17 9l4 6M21 9l-4 6" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5h.01" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10" width="14" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" />,
  erase: <path d="M9 5h11v14H9l-6-7 6-7zM12.5 9.5l5 5M17.5 9.5l-5 5" />,
  search: <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  bank: <path d="M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" />,
  minus: <path d="M5 12h14" />,
  plus: <path d="M12 5v14M5 12h14" />,
  shield: <path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6l7-3zM9 12l2 2 4-4" />,
  pass: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </>
  ),
  route: <path d="M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 15V9a4 4 0 0 1 4-4h4M18 9v6a4 4 0 0 1-4 4h-4" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  offline: <path d="M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5-2.7M2 9.5a14 14 0 0 1 4.3-2.6M12 20h.01M14 11a10 10 0 0 1 5 2M17.5 7a14 14 0 0 1 4.5 2.5" />,
};
export const Icon = ({ name, size }) => svg(PATHS[name] || PATHS.info, size);

/** Society mark: the three voice bars on a green tile. */
export function Mark({ size = 32 }) {
  return (
    <span className="sv-mark" aria-hidden="true" style={{ width: size, height: size }}>
      <i style={{ height: '28%' }} />
      <i style={{ height: '50%' }} />
      <i style={{ height: '34%' }} />
    </span>
  );
}

/** First letter of a name (grapheme-aware enough for Malayalam / Devanagari initials). */
export const initial = (name = '') => {
  const s = String(name).trim();
  if (!s) return '';
  try {
    const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    return seg.segment(s)[Symbol.iterator]().next().value?.segment || s[0];
  } catch {
    return s[0];
  }
};

export function Avatar({ name, size = 40 }) {
  return (
    <span className="sv-avatar" aria-hidden="true" style={{ width: size, height: size, fontSize: Math.round(size * 0.45) }}>
      {initial(name)}
    </span>
  );
}

/** Top app bar (S-M5): mark + "Sahakari Voice" + society name + avatar (account sheet). */
export function AppBar({ brand, sub, avatarName, avatarLabel, onAvatar, onBack, backLabel }) {
  return (
    <header className="sv-appbar">
      {onBack ? (
        <button type="button" className="sv-icon-btn" onClick={onBack} aria-label={backLabel}>
          <Icon name="back" />
        </button>
      ) : (
        <Mark />
      )}
      <div className="sv-appbar-text">
        <span className="sv-appbar-brand" lang="en">
          {brand}
        </span>
        {sub && <span className="sv-appbar-sub">{sub}</span>}
      </div>
      {onAvatar && (
        <button type="button" className="sv-icon-btn sv-avatar-btn" onClick={onAvatar} aria-label={avatarLabel} aria-haspopup="dialog">
          <Avatar name={avatarName} />
        </button>
      )}
    </header>
  );
}

/** List row: 44 px tonal icon tile + text (+ sub line) + chevron. */
export function Row({ icon, avatar, title, sub, onClick, trailing = 'chevron', selected = false, disabled = false, label, lang, tall = false }) {
  return (
    <button type="button" className={`sv-row ${selected ? 'is-selected' : ''} ${tall ? 'is-tall' : ''}`} onClick={onClick} disabled={disabled} aria-label={label} lang={lang}>
      {avatar ? <Avatar name={avatar} size={48} /> : icon ? <span className="sv-tile"><Icon name={icon} /></span> : null}
      <span className="sv-row-text">
        <span className="sv-row-title">{title}</span>
        {sub && <span className="sv-row-sub">{sub}</span>}
      </span>
      {trailing === 'chevron' ? (
        <span className="sv-row-end">
          <Icon name="chevron" size={22} />
        </span>
      ) : (
        trailing && <span className="sv-row-end sv-row-value">{trailing}</span>
      )}
    </button>
  );
}

export const RowList = ({ children, className = '' }) => <div className={`sv-rows ${className}`}>{children}</div>;

/** Key–value line inside a card. */
export const Kv = ({ k, v }) => (
  <div className="sv-kv">
    <span className="sv-kv-k">{k}</span>
    <span className="sv-kv-v">{v}</span>
  </div>
);

/** Outlined answer card: label + source chip, the amount, key–value rows, text-button actions. */
export function AnswerCard({ label, chip, amount, children, actions, className = '' }) {
  return (
    <section className={`sv-card ${className}`}>
      {(label || chip) && (
        <div className="sv-card-head">
          {label && <span className="sv-card-label">{label}</span>}
          {chip}
        </div>
      )}
      {amount != null && <div className="sv-amount">{amount}</div>}
      {children}
      {actions && <div className="sv-card-actions">{actions}</div>}
    </section>
  );
}

export function TextButton({ icon, children, onClick, label, ...rest }) {
  return (
    <button type="button" className="sv-text-btn" onClick={onClick} aria-label={label} {...rest}>
      {icon && <Icon name={icon} size={22} />}
      <span>{children}</span>
    </button>
  );
}

/** Filled / tonal / outlined button (12–14 px radius, ≥ 52 px). */
export function Button({ kind = 'filled', icon, children, className = '', ...rest }) {
  return (
    <button type="button" className={`sv-btn sv-btn-${kind} ${className}`} {...rest}>
      {icon && <Icon name={icon} size={22} />}
      <span>{children}</span>
    </button>
  );
}

/** Modal bottom sheet with a scrim. Escape and a scrim tap close it; focus moves in. */
export function Sheet({ label, onClose, children, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    ref.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="sv-sheet-layer">
      <div className="sv-scrim" aria-hidden="true" onClick={onClose} />
      <section ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} className={`sv-sheet ${className}`}>
        <span className="sv-handle" aria-hidden="true" />
        {children}
      </section>
    </div>
  );
}

/** Lock-screen PIN keypad: 68 px round keys; bottom row "forgot?" · 0 · delete. No OK key. */
export function PinPad({ onDigit, onErase, onForgot, forgotLabel, eraseLabel, disabled = false }) {
  const press = (d) => {
    try {
      navigator.vibrate?.(10);
    } catch {
      /* not supported */
    }
    onDigit(d);
  };
  return (
    <div className="sv-pinpad" role="group">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => (
        <button key={k} type="button" className="sv-key" onClick={() => press(k)} disabled={disabled}>
          {k}
        </button>
      ))}
      <button type="button" className="sv-key sv-key-text" onClick={onForgot}>
        {forgotLabel}
      </button>
      <button type="button" className="sv-key" onClick={() => press('0')} disabled={disabled}>
        0
      </button>
      <button type="button" className="sv-key sv-key-plain" onClick={onErase} aria-label={eraseLabel} disabled={disabled}>
        <Icon name="erase" size={28} />
      </button>
    </div>
  );
}

/**
 * Voice dock, fixed at the bottom of every member screen: "ടൈപ്പ്" left, 96 px mic FAB centre,
 * label under it. No ear button in the web build (deck only, see 04).
 */
export function VoiceDock({ state, label, fabLabel, typeLabel, onMic, onType, typeOpen = false, disabled = false, children }) {
  return (
    <footer className={`sv-dock is-${state}`}>
      {children}
      <div className="sv-dock-row">
        <button type="button" className={`sv-dock-side ${typeOpen ? 'is-on' : ''}`} onClick={onType} aria-pressed={typeOpen} aria-label={typeLabel}>
          <span className="sv-dock-side-tile">
            <Icon name="keyboard" />
          </span>
          <span className="sv-dock-side-label">{typeLabel}</span>
        </button>
        <button type="button" className="sv-fab" onClick={onMic} aria-label={fabLabel} disabled={disabled || state === 'thinking'} aria-busy={state === 'thinking'}>
          {state === 'speaking' ? <span className="sv-stop" aria-hidden="true" /> : state === 'thinking' ? <span className="sv-dots" aria-hidden="true"><i /><i /><i /></span> : <Icon name="mic" size={38} />}
        </button>
        <span className="sv-dock-side sv-dock-spacer" aria-hidden="true" />
      </div>
      <span className="sv-dock-label" aria-live="polite">
        {label}
      </span>
    </footer>
  );
}
