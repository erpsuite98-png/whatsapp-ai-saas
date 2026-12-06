// Queue worker entry point — CLI (Hostinger Cron can call `node src/worker/processQueue.js`)
// or via the HTTP route POST /api/worker/run. Exits after one batch; never long-running.
// NOTE: the AI cap check lives inside services/queueWorker.js
// (handleProcessIncoming calls checkAiCap before routeMessage); this file
// only delegates to processQueueOnce and has nothing of its own to wire.
const { processQueueOnce } = require('../services/queueWorker');

async function main() {
  const results = await processQueueOnce();
  // eslint-disable-next-line no-console
  console.log(JSON.stringify({ worker: 'processQueue', ...results }));
  process.exit(0);
}

if (require.main === module) {
  main().catch((e) => {
    // eslint-disable-next-line no-console
    console.error(e);
    process.exit(1);
  });
}

module.exports = { main };
