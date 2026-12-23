// Fails when portal/ was changed without running "npm run build".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildPortal } from '../portal/build.mjs';

test('investors/ matches portal/', async () => {
  for (const [name, text] of Object.entries(await buildPortal())) {
    const committed = await readFile(new URL(`../investors/${name}`, import.meta.url), 'utf8');
    assert.ok(committed === text, `investors/${name} is out of date. Run "npm run build".`);
  }
});
