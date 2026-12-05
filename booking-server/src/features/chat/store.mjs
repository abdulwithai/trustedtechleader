import { resolve } from 'node:path';
import { createJsonFile } from '../json-file.mjs';
import { emptyData, FILE_NAME, validateData } from './model.mjs';

/**
 * The chat data file: DATA_DIR/chat.json. Owner-only, atomic writes, refuses to start on a corrupt file.
 * @param {{ dataDir: string }} options
 */
export async function createChatStore({ dataDir }) {
  return createJsonFile({ file: resolve(dataDir, FILE_NAME), initial: emptyData, validate: validateData });
}
