// Server entry point. Stateless HTTP only — no long-running worker here;
// the queue worker is src/worker/processQueue.js, invoked by Hostinger Cron.
const config = require('./config/env');
const app = require('./app');

const server = app.listen(config.port, () => {
  // eslint-disable-next-line no-console
  console.log(`aiagent-backend listening on port ${config.port} (${config.env})`);
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));
