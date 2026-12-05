// localStorage helpers that never throw (private mode, disabled storage).

const PREFIX = 'rw:lab:';

export function load(key: string): string | null {
  try {
    return localStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

export function save(key: string, value: string) {
  try {
    localStorage.setItem(PREFIX + key, value);
  } catch {
    /* storage unavailable: preference lasts for this visit only */
  }
}

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A random visitor code such as "RW-7F3K-Q2M9". Purely local; nothing is counted. */
export function visitorCode(fixed = false): string {
  const stored = fixed ? null : load('visitor');
  if (stored) return stored;
  const bytes = new Uint8Array(8);
  if (fixed) bytes.set([7, 15, 3, 18, 22, 2, 19, 9]);
  else crypto.getRandomValues(bytes);
  const c = [...bytes].map((b) => ALPHABET[b % 32]).join('');
  const code = `RW-${c.slice(0, 4)}-${c.slice(4)}`;
  if (!fixed) save('visitor', code);
  return code;
}
