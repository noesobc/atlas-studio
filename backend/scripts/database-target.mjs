/**
 * Which database a PostgreSQL connection string points at, as "host:port/database".
 * Neon's pooled and direct strings for one branch differ only by "-pooler" in
 * the first part of the host, so it is removed: both give the same target.
 * Returns null when the string is not a PostgreSQL URL.
 *
 * @param {string} url
 * @param {{ keepPooler?: boolean }} [options]
 */
export function databaseTarget(url, { keepPooler = false } = {}) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') return null;
  const [first, ...rest] = parsed.hostname.toLowerCase().split('.');
  const host = [keepPooler ? first : first.replace(/-pooler$/, ''), ...rest].join('.');
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, '')) || 'postgres';
  return `${host}:${parsed.port || '5432'}/${database}`;
}
