const LABELS = {
  x: 'X',
  instagram: 'Instagram',
  discord: 'Discord',
};

const KEYS = ['x', 'instagram', 'discord'];

/** Drop one leading @ and surrounding whitespace. Internal characters stay put. */
export function stripHandle(raw) {
  let value = String(raw ?? '').trim();
  if (value.startsWith('@')) value = value.slice(1).trim();
  return value;
}

function validX(value) {
  return /^[A-Za-z0-9_]{1,15}$/.test(value);
}

function validDotted(value, min, max) {
  return new RegExp(`^[A-Za-z0-9._]{${min},${max}}$`).test(value)
    && !value.startsWith('.')
    && !value.endsWith('.')
    && !value.includes('..');
}

const CHECK = {
  x: validX,
  instagram: (value) => validDotted(value, 1, 30),
  discord: (value) => validDotted(value, 2, 32),
};

function listNames(keys) {
  const names = keys.map((key) => LABELS[key]);
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]}, ${names[1]}, and ${names[2]}`;
}

/**
 * At least one of X, Instagram, or Discord is required.
 * Each non-empty value must match that network's handle rules.
 */
export function validateHandles(input) {
  const source = input && typeof input === 'object' ? input : {};
  const fields = { x: '', instagram: '', discord: '' };
  const bad = [];

  for (const key of KEYS) {
    const raw = source[key];
    if (raw == null || raw === '') continue;
    if (typeof raw !== 'string') {
      bad.push(key);
      continue;
    }
    const value = stripHandle(raw);
    fields[key] = value;
    if (value === '') continue;
    if (!CHECK[key](value)) bad.push(key);
  }

  const any = KEYS.some((key) => fields[key] !== '');
  if (!any && bad.length === 0) {
    return { ok: false, error: 'Enter at least one handle.', fields };
  }
  if (bad.length) {
    const noun = bad.length === 1 ? 'handle' : 'handles';
    return { ok: false, error: `Check the ${listNames(bad)} ${noun}.`, fields };
  }
  return { ok: true, error: '', fields };
}

/** Accept only https Discord invite URLs returned by the API. The code itself is not stored here. */
export function safeDiscordInvite(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 200) return '';
  let url;
  try {
    url = new URL(value);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:') return '';
  if (url.username || url.password) return '';
  const host = url.hostname.toLowerCase();
  if (host !== 'discord.gg' && host !== 'discord.com' && host !== 'www.discord.com') return '';
  return url.toString();
}
