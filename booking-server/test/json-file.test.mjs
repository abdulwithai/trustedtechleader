import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createJsonFile } from '../src/features/json-file.mjs';

async function tempFile(name = 'feature.json') {
  const dir = await fs.mkdtemp(join(tmpdir(), 'ttl-json-file-'));
  return { dir, file: join(dir, name), cleanup: () => fs.rm(dir, { recursive: true, force: true }) };
}

const counterValidate = (data) => {
  if (!data || typeof data !== 'object' || typeof data.count !== 'number') throw new Error('count must be a number');
};

describe('createJsonFile', () => {
  test('reads the initial value when the file does not exist, and writes nothing until an update', async () => {
    const t = await tempFile();
    try {
      const store = await createJsonFile({ file: t.file, initial: { count: 0 }, validate: counterValidate });
      assert.deepEqual(store.read(), { count: 0 });
      await assert.rejects(fs.stat(t.file), { code: 'ENOENT' });
    } finally {
      await t.cleanup();
    }
  });

  test('initial may be a factory function', async () => {
    const t = await tempFile();
    try {
      const store = await createJsonFile({ file: t.file, initial: () => ({ count: 7 }), validate: counterValidate });
      assert.deepEqual(store.read(), { count: 7 });
    } finally {
      await t.cleanup();
    }
  });

  test('update applies the change, persists it, and survives a reopen', async () => {
    const t = await tempFile();
    try {
      const store = await createJsonFile({ file: t.file, initial: { count: 0 }, validate: counterValidate });
      const result = await store.update((draft) => {
        draft.count += 5;
        return draft.count;
      });
      assert.equal(result, 5);
      assert.equal(store.read().count, 5);

      const reopened = await createJsonFile({ file: t.file, initial: { count: 0 }, validate: counterValidate });
      assert.equal(reopened.read().count, 5);
      assert.deepEqual(JSON.parse(await fs.readFile(t.file, 'utf8')), { count: 5 });
    } finally {
      await t.cleanup();
    }
  });

  test('read returns a deep copy: changing it does not change the store', async () => {
    const t = await tempFile();
    try {
      const store = await createJsonFile({ file: t.file, initial: { items: [{ id: 'a' }] } });
      store.read().items.push({ id: 'b' });
      store.read().items[0].id = 'changed';
      assert.deepEqual(store.read(), { items: [{ id: 'a' }] });
    } finally {
      await t.cleanup();
    }
  });

  test('the value returned by update is a copy too', async () => {
    const t = await tempFile();
    try {
      const store = await createJsonFile({ file: t.file, initial: { items: [] } });
      const got = await store.update((draft) => {
        draft.items.push({ id: 'x' });
        return draft;
      });
      got.items.length = 0;
      assert.equal(store.read().items.length, 1);
    } finally {
      await t.cleanup();
    }
  });

  test('a throwing update leaves the data and the file unchanged', async () => {
    const t = await tempFile();
    try {
      const store = await createJsonFile({ file: t.file, initial: { count: 1 }, validate: counterValidate });
      await store.update((d) => { d.count = 2; });
      const before = await fs.readFile(t.file, 'utf8');
      await assert.rejects(store.update((d) => {
        d.count = 99;
        throw new Error('nope');
      }), /nope/);
      assert.equal(store.read().count, 2);
      assert.equal(await fs.readFile(t.file, 'utf8'), before);
    } finally {
      await t.cleanup();
    }
  });

  test('an update that fails validation is never saved', async () => {
    const t = await tempFile();
    try {
      const store = await createJsonFile({ file: t.file, initial: { count: 1 }, validate: counterValidate });
      await assert.rejects(store.update((d) => { d.count = 'many'; }), /count must be a number/);
      assert.equal(store.read().count, 1);
      await assert.rejects(fs.stat(t.file), { code: 'ENOENT' });
    } finally {
      await t.cleanup();
    }
  });

  test('concurrent updates are serialized: no lost writes', async () => {
    const t = await tempFile();
    try {
      const store = await createJsonFile({ file: t.file, initial: { count: 0 }, validate: counterValidate });
      await Promise.all(Array.from({ length: 25 }, (_, i) => store.update(async (d) => {
        // Yield in the middle of each change to expose any interleaving.
        await new Promise((resolve) => setImmediate(resolve));
        d.count += 1;
        return i;
      })));
      assert.equal(store.read().count, 25);
      const reopened = await createJsonFile({ file: t.file, initial: { count: 0 }, validate: counterValidate });
      assert.equal(reopened.read().count, 25);
    } finally {
      await t.cleanup();
    }
  });

  test('a corrupt file is refused with a clear message and is not overwritten', async () => {
    const t = await tempFile();
    try {
      await fs.writeFile(t.file, '{"count": 3,', 'utf8');
      await assert.rejects(
        createJsonFile({ file: t.file, initial: { count: 0 }, validate: counterValidate }),
        (err) => {
          assert.equal(err.name, 'StoreError');
          assert.match(err.message, /is corrupt \(not valid JSON\)/);
          assert.match(err.message, /Refusing to start so nothing is overwritten/);
          assert.ok(err.message.includes(t.file));
          return true;
        },
      );
      assert.equal(await fs.readFile(t.file, 'utf8'), '{"count": 3,');
    } finally {
      await t.cleanup();
    }
  });

  test('a file with the wrong shape is refused, with the validator reason', async () => {
    const t = await tempFile();
    try {
      await fs.writeFile(t.file, JSON.stringify({ count: 'x' }), 'utf8');
      await assert.rejects(
        createJsonFile({ file: t.file, initial: { count: 0 }, validate: counterValidate }),
        (err) => {
          assert.match(err.message, /has an unexpected shape|is invalid \(count must be a number\)/);
          assert.match(err.message, /Refusing to start/);
          return true;
        },
      );
    } finally {
      await t.cleanup();
    }
  });

  test('leftover temp files from an interrupted write are removed on open', async () => {
    const t = await tempFile();
    try {
      const stale = join(t.dir, 'feature.json.123.abc.tmp');
      await fs.writeFile(stale, 'partial', 'utf8');
      await fs.writeFile(join(t.dir, 'other.json'), '{}', 'utf8');
      await createJsonFile({ file: t.file, initial: {} });
      await assert.rejects(fs.stat(stale), { code: 'ENOENT' });
      assert.equal(await fs.readFile(join(t.dir, 'other.json'), 'utf8'), '{}');
    } finally {
      await t.cleanup();
    }
  });

  test('no temp file is left behind after a successful update', async () => {
    const t = await tempFile();
    try {
      const store = await createJsonFile({ file: t.file, initial: { count: 0 }, validate: counterValidate });
      await store.update((d) => { d.count = 1; });
      const names = await fs.readdir(t.dir);
      assert.deepEqual(names.filter((n) => n.endsWith('.tmp')), []);
      assert.deepEqual(names, ['feature.json']);
    } finally {
      await t.cleanup();
    }
  });

  test('on POSIX the data file is owner-only (0600) and the directory is 0700', { skip: process.platform === 'win32' }, async () => {
    const t = await tempFile();
    try {
      const store = await createJsonFile({ file: t.file, initial: { count: 0 }, validate: counterValidate });
      await store.update((d) => { d.count = 1; });
      assert.equal((await fs.stat(t.file)).mode & 0o777, 0o600);
      assert.equal((await fs.stat(t.dir)).mode & 0o777, 0o700);
    } finally {
      await t.cleanup();
    }
  });

  test('rejects bad arguments', async () => {
    await assert.rejects(createJsonFile({ initial: {} }), TypeError);
    await assert.rejects(createJsonFile({ file: join(tmpdir(), 'x.json'), initial: {}, validate: 'no' }), TypeError);
    const t = await tempFile();
    try {
      const store = await createJsonFile({ file: t.file, initial: {} });
      await assert.rejects(store.update('not a function'), TypeError);
    } finally {
      await t.cleanup();
    }
  });
});
