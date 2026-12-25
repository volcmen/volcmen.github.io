import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { resolve } from 'node:path';

const web = resolve(import.meta.dir, '../../../engines/ioquake3/web');

interface Module {
  preRun: ((instance: unknown) => void)[];
  onExit: (code: number) => void;
}

// What the fake engine was asked to do, and the config in its filesystem.
let calls: string[] = [];
let config = '';
let booted: Module;
let onTick: () => void = () => undefined;

const instance = {
  FS: { readFile: () => config, mkdirTree: () => undefined, writeFile: () => undefined },
  addRunDependency: () => undefined,
  removeRunDependency: () => undefined,
  ccall: (name: string) => {
    calls.push(name);
    if (name === 'Q3_Tick') onTick();
    return name === 'Q3_Cvar' ? 'out of memory' : 0;
  },
};

// The built engine sits next to client.js only in public/quake3/.
mock.module(resolve(web, 'ioquake3.min.js'), () => ({
  default: async (options: Module) => {
    booted = options;
    for (const run of options.preRun) run(instance);
    return instance;
  },
}));

const saved = { window: globalThis.window, document: globalThis.document };
afterAll(() => void Object.assign(globalThis, saved));

interface Client {
  command: (text: string) => void;
  cvar: (name: string) => string;
  state: () => number;
  tick: () => void;
  config: () => string | null;
}
type Boot = (options: object) => Promise<Client>;

let boot: Boot;
beforeAll(async () => {
  const canvas = { addEventListener: () => undefined };
  const page = { addEventListener: () => undefined } as { q3boot?: Boot };
  Object.assign(globalThis, { window: page, document: { getElementById: () => canvas } });
  await import(`${web}/client.js?exit`);
  boot = page.q3boot as Boot;
});

async function start() {
  calls = [];
  config = 'seta sensitivity "5"';
  onTick = () => undefined;
  const exits: [number, string][] = [];
  const client = await boot({
    args: [],
    files: [],
    baseGame: 'baseoa',
    configPath: '/q3home/q3config.cfg',
    onExit: (code: number, reason: string) => void exits.push([code, reason]),
  });
  return { client, exits };
}

describe('after the engine stops', () => {
  test('the page gets the config written by the quit, and nothing calls the engine', async () => {
    const { client, exits } = await start();
    config = 'seta sensitivity "6"';
    booted.onExit(0);
    booted.onExit(0);
    expect(exits).toEqual([[0, '']]);

    calls = [];
    config = '';
    client.command('disconnect');
    client.tick();
    expect(client.state()).toBe(1);
    expect(client.cvar('com_errorMessage')).toBe('');
    expect(client.config()).toBe('seta sensitivity "6"');
    expect(calls).toEqual([]);
  });

  test('a failure carries the message of the engine', async () => {
    const { exits } = await start();
    booted.onExit(3);
    expect(exits).toEqual([[3, 'out of memory']]);
  });

  test('a quit inside a tick does not throw into the page', async () => {
    const { client, exits } = await start();
    onTick = () => {
      booted.onExit(0);
      throw new Error('ExitStatus');
    };
    expect(() => client.tick()).not.toThrow();
    expect(exits).toHaveLength(1);
  });
});
