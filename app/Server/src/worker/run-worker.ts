import { createDatabase, type Database } from '@lpm/database';
import { Redis } from 'ioredis';

import {
  createInvalidationPublisher,
  createThumbnailMaker,
  createWebhookPlanner,
  type DomainEventConsumer,
} from '../outbox/index.js';
import { ObjectStore, type ObjectStoreOptions } from '../storage/index.js';
import { runOutboxLoop } from './run-outbox-loop.js';

/**
 * Everything the worker needs to know, however it was started.
 *
 * The same whether it runs inside the app, which is how an install runs it, or
 * on its own with `worker.js`, which is how somebody who wants it apart runs it.
 */
export interface WorkerSettings {
  readonly databaseUrl: string;
  readonly redisUrl: string;
  readonly storage: ObjectStoreOptions;
  /**
   * The key a repository's private key and a project's webhooks were
   * encrypted with, if this install has one.
   */
  readonly appSecret: string | undefined;
  /** Where people open LPM, so a webhook's message can link to the card. */
  readonly baseUrl: string | null;
  /** How long to wait after an empty pass before looking again. */
  readonly pollIntervalMs: number;
  /** Where the worker says it is still going round. */
  readonly heartbeatFile: string;
}

/**
 * Opens the worker's own connections and goes round until `signal` is aborted.
 *
 * Its own, even inside the app: the drain holds a transaction open while every
 * consumer runs, and on a pool the API shares that is a connection a request is
 * waiting for. A handful of connections of its own keeps the two from queueing
 * behind each other.
 *
 * Returns after the pass in flight, with its connections closed.
 */
export async function runWorker(settings: WorkerSettings, signal: AbortSignal): Promise<void> {
  const database = createDatabase({ connectionString: settings.databaseUrl, maxConnections: 4 });
  const redis = new Redis(settings.redisUrl);
  const storage = new ObjectStore(settings.storage);

  try {
    await runOutboxLoop({
      database,
      consumers: createConsumers({ redis, database, storage, baseUrl: settings.baseUrl }),
      pollIntervalMs: settings.pollIntervalMs,
      heartbeatFile: settings.heartbeatFile,
      appSecret: settings.appSecret,
      signal,
    });
  } finally {
    redis.disconnect();
    await database.destroy();
  }
}

/** A worker started inside another process, and how to stop it. */
export interface RunningWorker {
  /** Asks it to stop, and waits for the pass in flight to finish. */
  stop(): Promise<void>;
}

export interface InProcessOptions {
  /** What runs the worker. `runWorker` unless a test answers for it. */
  readonly run?: (settings: WorkerSettings, signal: AbortSignal) => Promise<void>;
  /** Told when the worker stops for good. The default writes it to stderr. */
  readonly report?: (error: unknown) => void;
}

/**
 * Starts the worker inside the app, beside the API.
 *
 * This is what makes the worker part of the image rather than of the compose
 * file. An install whose compose file predates the worker, or was never told
 * about it, gets one anyway when it pulls the new image, and nobody has to
 * edit anything to have their webhooks sent and their thumbnails made.
 *
 * A separate worker as well is fine. Every piece of work it does is claimed
 * with `for update skip locked` or a hold of its own, so two of them share the
 * work rather than doing it twice.
 *
 * Never throws, and never takes the API down with it: a worker that stops for
 * good is reported and the app carries on serving.
 */
export function startWorkerInProcess(
  settings: WorkerSettings,
  options: InProcessOptions = {},
): RunningWorker {
  const stopping = new AbortController();
  const run = options.run ?? runWorker;
  const report = options.report ?? reportToStderr;
  // Started now rather than on a later tick, and inside a promise so that one
  // that throws before it is running is reported like one that fails later.
  const running = new Promise<void>((resolve) => {
    resolve(run(settings, stopping.signal));
  }).catch(report);

  return {
    async stop(): Promise<void> {
      stopping.abort();
      await running;
    },
  };
}

function reportToStderr(error: unknown): void {
  const reason = error instanceof Error ? error.message : 'Unknown error';

  process.stderr.write(`The worker inside the app stopped: ${reason}\n`);
}

/**
 * Consumers registered here receive every domain event.
 *
 * The drain runs whether or not any of them care about a given event, so one
 * nothing listens for is marked processed rather than piling up.
 */
function createConsumers({
  redis,
  database,
  storage,
  baseUrl,
}: {
  redis: Redis;
  database: Database;
  storage: ObjectStore;
  baseUrl: string | null;
}): readonly DomainEventConsumer[] {
  return [
    createInvalidationPublisher(redis),
    createThumbnailMaker(database, storage),
    createWebhookPlanner(database, { baseUrl }),
  ];
}
