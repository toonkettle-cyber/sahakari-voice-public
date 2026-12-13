// Large on-screen number keypad: phone number and PIN on the login screens.
import { EraseIcon } from './Icons.jsx';
import { ML, EN } from './strings.js';

export default function Keypad({ value, onChange, onSubmit, maxLength = 6, masked = false, prefix = '', format = (v) => v }) {
  const press = (d) => value.length < maxLength && onChange(value + d);
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  return (
    <div className="keypad-wrap">
      <output className="keypad-display" aria-live="polite">
        <span className="prefix">{prefix}</span>
        {masked ? '•'.repeat(value.length) : format(value)}
        <span className="caret" />
      </output>
      <div className="keypad" role="group">
        {keys.map((k) => (
          <button key={k} type="button" className="key" onClick={() => press(k)}>
            {k}
          </button>
        ))}
        <button type="button" className="key key-erase" aria-label="Delete" onClick={() => onChange(value.slice(0, -1))}>
          <EraseIcon />
        </button>
        <button type="button" className="key" onClick={() => press('0')}>
          0
        </button>
        <button type="button" className="key key-ok" disabled={!value} onClick={onSubmit}>
          {ML.ok}
          <small>{EN.ok}</small>
        </button>
      </div>
    </div>
  );
}
