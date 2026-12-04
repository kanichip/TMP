import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { input } from './fixture.js';

test('配布HTML内のWorkerが有効な組み合わせと入力エラーを返す', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tennis-browser-'));
  try {
    execFileSync(process.execPath, ['scripts/build.mjs', directory]);
    const html = await readFile(join(directory, 'index.html'), 'utf8');
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const declaration = script.split('\n').find(line => line.startsWith('const workerSource = '));
    const workerSource = runInNewContext(declaration + '\nworkerSource');
    const messages = [];
    const self = { postMessage: message => messages.push(message) };
    runInNewContext(workerSource, { self, performance, structuredClone });
    self.onmessage({ data: { input, options: { seed: 13, maxIterations: 20 } } });
    assert.equal(messages[0].result.validation.valid, true);
    assert.equal(messages[0].result.schedule.length, 6);
    self.onmessage({ data: { input: { ...input, courts: 0 } } });
    assert.match(messages[1].error, /courts/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
