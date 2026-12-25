import { afterAll, describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';

const root = resolve(import.meta.dir, '../../..');

type Lock = (options?: { unadjustedMovement: boolean }) => Promise<void> | undefined;

const saved = { window: globalThis.window, document: globalThis.document };
afterAll(() => void Object.assign(globalThis, saved));

let loads = 0;
/** Runs client.js against a canvas with the given requestPointerLock. */
async function lockWith(native: Lock) {
  const canvas = { addEventListener: () => undefined, requestPointerLock: native as () => unknown };
  Object.assign(globalThis, { window: {}, document: { getElementById: () => canvas } });
  // A query gives each test its own copy of the module.
  await import(`${root}/engines/ioquake3/web/client.js?${loads++}`);
  return () => canvas.requestPointerLock() as Promise<void>;
}

describe('pointer lock', () => {
  test('asks for raw mouse movement and falls back when it is not supported', async () => {
    const asked: unknown[] = [];
    const lock = await lockWith(async options => {
      asked.push(options);
      if (options) throw new DOMException('', 'NotSupportedError');
    });
    await lock();
    await lock();
    expect(asked).toEqual([{ unadjustedMovement: true }, undefined, undefined]);
  });

  test('a refusal right after Esc is quiet and does not give up on raw movement', async () => {
    const asked: unknown[] = [];
    const lock = await lockWith(async options => {
      asked.push(options);
      throw new DOMException('', 'SecurityError');
    });
    await lock();
    await lock();
    expect(asked).toEqual([{ unadjustedMovement: true }, { unadjustedMovement: true }]);
  });

  test('a browser that returns no promise is asked once', async () => {
    const asked: unknown[] = [];
    const lock = await lockWith(options => void asked.push(options));
    await lock();
    expect(asked).toHaveLength(1);
  });
});

test.each(['client.html', 'client.js', 'server-worker.js'])(
  'the published %s matches its source',
  async name => {
    const source = await Bun.file(resolve(root, 'engines/ioquake3/web', name)).text();
    expect(await Bun.file(resolve(root, 'public/quake3', name)).text()).toBe(source);
  },
);
