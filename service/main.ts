import http from 'node:http';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { OPENCHAMBER_HOST_CALLBACK_URL_ENV, OPENCHAMBER_LOCALE_ENV, OPENCHAMBER_SERVICE_DATA_DIR, createServiceHost } from '@openchamber/sdk';
import { CACHE_THREAD, createThreadedCacheReads, serveCacheReads } from './cache-thread.js';
import { NOTIFY_POLL_MS, createRunNotifier } from './run-notifier.js';
import { resolveServiceConfig, type ServiceConfig } from './config.js';
import type { EditingOptions } from './dashboard-editing.js';
import { directReads } from './dashboard-routes.js';
import { createExtensionService } from './server.js';

const port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
const token = process.env.OPENCHAMBER_SERVICE_TOKEN ?? '';

// The one background read: it runs with no panel open, so that a run that ends is reported.
const startNotifications = (config: ServiceConfig): void => {
  if (config.state === 'invalid' || !process.env[OPENCHAMBER_HOST_CALLBACK_URL_ENV]) return;
  const host = createServiceHost({ env: process.env });
  const notifier = createRunNotifier({
    databasePath: config.paths.magicContextDatabase,
    startedAt: Date.now(),
    send: (notification) => host.notify(notification),
    // A host that cannot say which language it is in gets the one it started the service with.
    readLocale: async () => await host.readLocale?.().catch(() => undefined) ?? process.env[OPENCHAMBER_LOCALE_ENV] ?? 'en',
  });
  setInterval(() => { void notifier.tick(); }, NOTIFY_POLL_MS);
};

// Without the host, the service cannot read the Allow editing setting, and editing stays off.
const editingOptions = (): EditingOptions => ({
  readSettings: process.env[OPENCHAMBER_HOST_CALLBACK_URL_ENV] ? createServiceHost({ env: process.env }).readSettings : undefined,
  dataDirectory: process.env[OPENCHAMBER_SERVICE_DATA_DIR] || undefined,
});

const start = async (): Promise<http.Server> => {
  const config = await resolveServiceConfig();
  const server = createExtensionService({ port, token, config, cacheReads: createThreadedCacheReads(new URL(import.meta.url)), editing: editingOptions() });
  server.listen(port, '127.0.0.1', () => startNotifications(config));
  return server;
};

// The service starts this file a second time, as the thread for its slow reads.
if (!isMainThread && workerData === CACHE_THREAD) serveCacheReads(parentPort!, directReads);
else {
  void start().catch(() => {
    process.exitCode = 1;
  });
}
