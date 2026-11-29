const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

/**
 * Redacts anything that looks like an OAuth/bearer credential from log text.
 * @param {string} text
 */
export function redact(text) {
  return String(text)
    .replace(/Bearer\s+[^\s,;]+/gi, 'Bearer [redacted]')
    .replace(/ya29\.[\w-]+/g, '[redacted]')
    .replace(/1\/\/[\w-]{10,}/g, '[redacted]');
}

/**
 * Short, redacted text for an error.
 * @param {unknown} err
 */
export function errorText(err) {
  const text = err instanceof Error ? err.message : String(err);
  return redact(text).slice(0, 300);
}

/** @param {unknown} meta */
export function formatMeta(meta) {
  if (meta === undefined) return '';
  if (meta instanceof Error) return errorText(meta);
  if (typeof meta === 'string') return redact(meta).slice(0, 500);
  try {
    return redact(JSON.stringify(meta)).slice(0, 1000);
  } catch {
    return '[unserializable]';
  }
}

/**
 * Creates a minimal leveled logger, one line per entry.
 * @param {{ level?: string, write?: (line: string, level: string) => void }} [options]
 */
export function createLogger({ level = 'info', write } = {}) {
  const min = LEVELS[level] ?? LEVELS.info;
  const defaultWrite = (line, lvl) => {
    if (lvl === 'error') console.error(line);
    else if (lvl === 'warn') console.warn(line);
    else console.log(line);
  };
  const out = write ?? defaultWrite;
  const emit = (lvl, msg, meta) => {
    if (LEVELS[lvl] < min) return;
    const suffix = meta === undefined ? '' : ` ${formatMeta(meta)}`;
    out(`${new Date().toISOString()} ${lvl.toUpperCase()} ${redact(msg)}${suffix}`, lvl);
  };
  return {
    debug: (msg, meta) => emit('debug', msg, meta),
    info: (msg, meta) => emit('info', msg, meta),
    warn: (msg, meta) => emit('warn', msg, meta),
    error: (msg, meta) => emit('error', msg, meta),
  };
}
