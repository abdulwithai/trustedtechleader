// Local-only stand-in for the Slack incoming webhook. Used by the local booking-server instead of Slack.
// booking-server only accepts https:// webhook URLs, so this listens on https with a self-signed certificate.
// booking-server trusts that certificate through NODE_EXTRA_CA_CERTS (set by booking-server.start.sh).
// Every POST body is appended to SLACK_CAPTURE_OUT (one JSON object per line). Nothing is sent anywhere.
//
// Env: SLACK_LISTENER_PORT (default 9443), SLACK_LISTENER_KEY, SLACK_LISTENER_CERT (PEM paths),
//      SLACK_CAPTURE_OUT (output file, required).
import { createServer } from 'node:https';
import { readFileSync, appendFileSync } from 'node:fs';

const port = Number(process.env.SLACK_LISTENER_PORT || 9443);
const outFile = process.env.SLACK_CAPTURE_OUT;
if (!outFile) {
  console.error('SLACK_CAPTURE_OUT is required');
  process.exit(2);
}
const key = readFileSync(process.env.SLACK_LISTENER_KEY);
const cert = readFileSync(process.env.SLACK_LISTENER_CERT);

const server = createServer({ key, cert }, (req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks).toString('utf8');
    const line = JSON.stringify({ at: new Date().toISOString(), method: req.method, url: req.url, body });
    appendFileSync(outFile, line + '\n');
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('ok');
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`slack-listener (local only) on https://127.0.0.1:${port} -> ${outFile}`);
});

const stop = () => server.close(() => process.exit(0));
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
