// Shows the site and rebuilds it after every save: node site/dev.mjs [--preview] [port]
// Watches site/ and public/. Refresh the browser to see a change. Stop with Ctrl+C.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.dirname(HERE);
const WATCH = [HERE, path.join(ROOT, 'public')];
const args = process.argv.slice(2);
const run = (script, extra, stdio = 'inherit') => spawn(process.execPath, [path.join(HERE, script), ...extra], { stdio });

/** Every file with its size and save time. Windows also reports files that were only read, so compare before building. */
const snapshot = () => WATCH.flatMap((dir) => fs.readdirSync(dir, { recursive: true }).map((f) => {
  const s = fs.statSync(path.join(dir, f), { throwIfNoEntry: false });
  return s?.isFile() ? `${dir}/${f} ${s.size} ${s.mtimeMs}` : '';
})).join('\n');

let built = '', building = false, timer;
function update() {
  if (building) return; // checked again when this build ends
  let now;
  try { now = snapshot(); } catch { return later(); } // a folder was being moved or deleted
  if (now === built) return;
  built = now;
  building = true;
  run('build.mjs', args.filter((a) => a === '--preview')).on('close', (code) => {
    building = false;
    console.log(code ? 'Build failed. Fix the error above and save again.' : `Updated ${new Date().toLocaleTimeString()}. Refresh the browser.`);
    later();
  });
}
function later() { clearTimeout(timer); timer = setTimeout(update, 150); } // one build for several quick saves

// Build only once the server has its port. Two copies running at once would break each other's output folder.
const server = run('serve.mjs', args, ['inherit', 'pipe', 'inherit']);
server.stdout.pipe(process.stdout);
server.stdout.once('data', () => {
  for (const dir of WATCH) fs.watch(dir, { recursive: true }, later);
  update();
});
server.on('close', (code) => {
  if (code) console.error('The website server stopped. If the error says EADDRINUSE, it is already running: close the other one, or add a port, like 9101.');
  process.exit(code ?? 0);
});
process.on('exit', () => server.kill());
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(0));
