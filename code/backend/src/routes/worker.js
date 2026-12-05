// Queue worker trigger for Hostinger Cron (HTTP).
// POST /api/worker/run with header X-Worker-Secret: <WORKER_SECRET>.
// The worker itself is not long-running; this runs one batch and returns.
const express = require('express');
const config = require('../config/env');
const { processQueueOnce } = require('../services/queueWorker');
const { ApiError } = require('../utils/helpers');

const router = express.Router();

router.post('/run', async (req, res, next) => {
  try {
    if (!config.worker.secret || req.headers['x-worker-secret'] !== config.worker.secret) {
      throw new ApiError(401, 'Invalid worker secret');
    }
    const results = await processQueueOnce();
    res.json({ data: results });
  } catch (e) { next(e); }
});

module.exports = router;
