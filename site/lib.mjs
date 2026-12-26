// Small HTML helpers used by build.mjs and check.mjs. No dependencies.
const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '));
export const esc = (s) => String(s).replace(/&(?!#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** End index of the element that starts at `start` (html[start] is "<"). */
export function endOf(html, start) {
  const re = /<(\/?)([a-zA-Z][\w-]*)(?:"[^"]*"|'[^']*'|[^'">])*?(\/?)>/g;
  re.lastIndex = start;
  let depth = 0;
  for (let m; (m = re.exec(html)); ) {
    if (m[1]) depth--;
    else if (!m[3] && !VOID.has(m[2].toLowerCase())) depth++;
    if (depth === 0) return re.lastIndex;
  }
  throw new Error('No end for element at: ' + html.slice(start, start + 120));
}

/** Calls fn(elementHtml) for each outermost match of an opening-tag regex and puts the result in its place. */
export function replaceEl(html, open, fn) {
  const re = new RegExp(open.source, 'g');
  let out = '', at = 0;
  for (let m; (m = re.exec(html)); ) {
    const end = endOf(html, m.index);
    out += html.slice(at, m.index) + fn(html.slice(m.index, end), m);
    at = re.lastIndex = end;
  }
  return out + html.slice(at);
}

/** The text a reader sees, on one line. */
export const text = (html) => html
  .replace(/<(script|style|svg|template)\b[\s\S]*?<\/\1>/g, ' ').replace(/<!--[\s\S]*?-->/g, '')
  .replace(/<\/?(?:b|a|i|em|strong|span|ui-t|small|mark|abbr|time)\b[^>]*>/g, '').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'")
  .replace(/\s+/g, ' ').trim();

/** A page file starts with <!-- key: value ... -->. Returns { meta, body }. */
export function frontMatter(src) {
  const m = src.match(/^<!--\n([\s\S]*?)\n-->\n?/);
  if (!m) throw new Error('Missing front matter');
  const meta = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta, body: src.slice(m[0].length) };
}
