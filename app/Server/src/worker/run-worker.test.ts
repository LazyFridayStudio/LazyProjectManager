import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createSortableId } from '@lpm/database';
import { createTestDatabase, seedInstall, type TestDatabase } from '@lpm/database/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { runWorker, startWorkerInProcess, type WorkerSettings } from './run-worker.js';

/**
 * The worker as a whole: its own connections, the loop, and stopping.
 *
 * What the app runs inside itself and `worker.js` runs on its own. Against a
 * real database and a real Redis, because the point of `runWorker` is opening
 * and closing them, and the invalidations it publishes go to Redis whether
 * anybody is listening or not.
 */

let testDatabase: TestDatabase;
let directory: string;

beforeAll(async () => {
  testDatabase = await createTestDatabase();
  directory = await mkdtemp(join(tmpdir(), 'lpm-run-worker-'));
});

afterAll(async () => {
  await testDatabase.close();
  await rm(directory, { recursive: true, force: true });
});

beforeEach(async () => {
  await testDatabase.truncateAllTables();
});

function readRedisUrl(): string {
  const url = process.env.REDIS_URL;

  if (url === undefined || url === '') {
    throw new Error(
      'REDIS_URL is not set. The worker test needs the local stack: run `pnpm stack:up`.',
    );
  }

  return url;
}

/** This test's own schema, as a connection string, which is how the worker is given its database. */
function schemaUrl(): string {
  const url = new URL(process.env.DATABASE_URL ?? '');

  url.searchParams.set('options', `-c search_path=${testDatabase.schemaName},public`);

  return url.toString();
}

function settings(heartbeatFile: string): WorkerSettings {
  return {
    databaseUrl: schemaUrl(),
    redisUrl: readRedisUrl(),
    // Never reached: nothing here is uploaded, so no thumbnail is asked for.
    storage: {
      endpoint: 'http://127.0.0.1:9',
      bucket: 'unused',
      accessKey: 'unused',
      secretKey: 'unused',
      forcePathStyle: true,
    },
    appSecret: undefined,
    baseUrl: null,
    pollIntervalMs: 5,
    heartbeatFile,
  };
}

async function waitFor(check: () => Promise<boolean>): Promise<void> {
  const giveUpAt = Date.now() + 10_000;

  while (!(await check())) {
    if (Date.now() > giveUpAt) {
      throw new Error('Waited ten seconds and it never happened.');
    }

    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

describe('GIVEN the worker, with connections of its own', () => {
  describe('WHEN it runs until it is asked to stop', () => {
    it('THEN it drains what is waiting, says it is alive, and returns once stopped', async () => {
      const { accountId } = await seedInstall(testDatabase.database);
      const eventId = createSortableId();
      await testDatabase.database
        .insertInto('domainEvent')
        .values({
          id: eventId,
          accountId,
          aggregateType: 'test',
          aggregateId: accountId,
          name: 'test.waiting',
          payload: JSON.stringify({}),
          actorId: null,
        })
        .execute();
      const heartbeatFile = join(directory, 'drains');
      const stopping = new AbortController();

      const running = runWorker(settings(heartbeatFile), stopping.signal);
      await waitFor(async () => {
        const event = await testDatabase.database
          .selectFrom('domainEvent')
          .select('processedAt')
          .where('id', '=', eventId)
          .executeTakeFirstOrThrow();

        return event.processedAt !== null && (await exists(heartbeatFile));
      });
      stopping.abort();

      await expect(running).resolves.toBeUndefined();
    });
  });
});

describe('GIVEN the worker started inside the app', () => {
  describe('WHEN the app starts it and later stops', () => {
    it('THEN it is handed the settings, and stopping waits for the pass in flight', async () => {
      const told = settings(join(directory, 'inside'));
      const seen: WorkerSettings[] = [];
      let finished = false;

      const worker = startWorkerInProcess(told, {
        run: async (given, signal) => {
          seen.push(given);
          if (!signal.aborted) {
            await new Promise((resolve) => {
              signal.addEventListener('abort', resolve);
            });
          }
          finished = true;
        },
      });
      await worker.stop();

      expect(seen).toEqual([told]);
      expect(finished).toBe(true);
    });
  });

  describe('WHEN the worker stops for good on its own', () => {
    it('THEN it is reported, and stopping the app afterwards still works', async () => {
      const reported: unknown[] = [];

      const worker = startWorkerInProcess(settings(join(directory, 'broken')), {
        run: () => Promise.reject(new Error('The database went away for good.')),
        report: (error) => reported.push(error),
      });
      await worker.stop();

      expect(reported).toEqual([new Error('The database went away for good.')]);
    });

    it('THEN by default it says so on stderr, where `docker compose logs app` shows it', async () => {
      const written: string[] = [];
      const write = vi.spyOn(process.stderr, 'write').mockImplementation((text) => {
        written.push(String(text));
        return true;
      });

      try {
        const worker = startWorkerInProcess(settings(join(directory, 'stderr')), {
          run: () => Promise.reject(new Error('The database went away for good.')),
        });
        await worker.stop();
      } finally {
        write.mockRestore();
      }

      expect(written).toEqual([
        'The worker inside the app stopped: The database went away for good.\n',
      ]);
    });

    it('THEN a worker that throws before it is running is reported too, not thrown at the app', async () => {
      const reported: unknown[] = [];

      const worker = startWorkerInProcess(settings(join(directory, 'throws')), {
        run: () => {
          throw new Error('No such host.');
        },
        report: (error) => reported.push(error),
      });
      await worker.stop();

      expect(reported).toEqual([new Error('No such host.')]);
    });
  });
});
