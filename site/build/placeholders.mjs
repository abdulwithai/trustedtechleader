// Hides unfinished parts of the site and lists them in PLACEHOLDERS.md.
import fs from 'node:fs';
import path from 'node:path';
import { replaceEl, text } from '../lib.mjs';

const OPEN = /\[[^\]\n<>]{2,}\]|data-picture-slot/;

/**
 * Returns { todos, publicise }. todos collects what is still open, in the order it is found.
 * publicise(html, url) removes every part marked data-todo that still has a [bracket] or an empty picture slot.
 * It unmarks the ones you filled in. In preview, the open parts stay visible.
 */
export function createPlaceholders(preview) {
  const todos = [];
  function publicise(html, url) {
    return replaceEl(html, /<[a-zA-Z][\w-]*(?=\s)(?:"[^"]*"|[^">])*?\sdata-todo(?=[\s>])/, (el) => {
      const end = el.indexOf('>') + 1;
      const inner = publicise(el.slice(end), url), whole = el.slice(0, end) + inner;
      const label = text(el.replace(/<(span|b|h\d|p)\b/g, ' <$1')).slice(0, 110);
      if (OPEN.test(whole.replace(/<p class="x-ph">[\s\S]*?<\/p>/, ''))) {
        todos.push({ url, label });
        return preview ? el : '';
      }
      return whole.replace(/\sdata-todo(?=[\s>])/, '').replace(/<p class="x-ph">[\s\S]*?<\/p>\n?/, '').replace('class="x-prf rv"', 'class="rv"');
    });
  }
  return { todos, publicise };
}

/** Writes PLACEHOLDERS.md at the repo root, one checkbox line per open item. */
export function writePlaceholders(root, todos) {
  const lines = todos.map((t) => `- [ ] ${t.url}: ${t.label}`);
  fs.writeFileSync(path.join(root, 'PLACEHOLDERS.md'), `# Still to fill in\n\nWritten by the build. These parts are hidden on the live site until you fill them in.\nSee "Fill in a placeholder" in README.md.\n\n${lines.join('\n')}\n`);
}
