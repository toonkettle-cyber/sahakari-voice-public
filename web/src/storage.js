// Per-device conveniences only (remembered society, one-time hints). Never member data.
export const store = {
  get(key) {
    try {
      return window.localStorage.getItem('sahakari.' + key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      if (value == null) window.localStorage.removeItem('sahakari.' + key);
      else window.localStorage.setItem('sahakari.' + key, value);
    } catch {
      /* private mode etc. */
    }
  },
};
