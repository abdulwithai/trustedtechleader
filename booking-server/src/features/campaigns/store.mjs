import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { createJsonFile } from '../json-file.mjs';

/**
 * Campaign data in one JSON file (dataDir/campaigns.json), written atomically by json-file.mjs.
 * It holds the unsubscribe-token secret, templates, broadcasts, sequences, enrollments, the suppression list,
 * the outbox queue, review requests, and a map from email to its unsubscribe token id.
 */

export const FILE_NAME = 'campaigns.json';
const LISTS = Object.freeze(['templates', 'broadcasts', 'sequences', 'enrollments', 'suppression', 'outbox', 'reviews']);

/** @returns {any} */
export function emptyCampaignData() {
  return {
    version: 1,
    secret: randomBytes(32).toString('base64'),
    templates: [],
    broadcasts: [],
    sequences: [],
    enrollments: [],
    suppression: [],
    outbox: [],
    reviews: [],
    unsubscribeIds: {},
    sendPausedUntil: null, // ISO time; set by a 15-minute pause (429, 5xx, or a pre-send failure) or a 5-minute pause (uncertain failure)
  };
}

/** @param {any} data */
function validateCampaignData(data) {
  if (!data || typeof data !== 'object' || data.version !== 1) throw new Error('unexpected version');
  if (typeof data.secret !== 'string' || Buffer.from(data.secret, 'base64').length < 32) throw new Error('missing secret');
  for (const key of LISTS) {
    if (!Array.isArray(data[key])) throw new Error(`missing list ${key}`);
  }
  if (!data.unsubscribeIds || typeof data.unsubscribeIds !== 'object' || Array.isArray(data.unsubscribeIds)) {
    throw new Error('missing unsubscribe ids');
  }
}

/**
 * Opens the campaign store. The secret is saved at once, so unsubscribe links keep working after a restart.
 * @param {{ dataDir: string }} options dataDir must be absolute
 */
export async function createCampaignStore({ dataDir }) {
  const store = await createJsonFile({
    file: join(dataDir, FILE_NAME),
    initial: emptyCampaignData,
    validate: validateCampaignData,
  });
  await store.update(() => {});
  return store;
}
