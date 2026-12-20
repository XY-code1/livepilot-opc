'use strict';
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.LIVEPILOT_DATA_DIR
  ? path.resolve(process.env.LIVEPILOT_DATA_DIR)
  : path.join(ROOT, 'data');

module.exports = {
  ROOT,
  DATA_DIR,
  WEB_DIR: path.join(ROOT, 'web'),
  DB_FILE: path.join(DATA_DIR, 'db.json'),
  KEY_FILE: path.join(DATA_DIR, '.master.key'),
  HOST: process.env.HOST || '127.0.0.1',
  PORT: Number(process.env.PORT || 8686),
  BODY_LIMIT: 512 * 1024,
  AGENT_TEXT_LIMIT: 4000,
  SESSION_TTL_MS: 7 * 24 * 3600 * 1000,
  CONFIRM_TTL_MS: 90 * 1000,
  RUN_TTL_MS: 30 * 60 * 1000,
  AGENT_STEP_DELAY_MS: Number(process.env.AGENT_STEP_DELAY_MS || 320),
  RATE: {
    general: { windowMs: 60 * 1000, max: 900 },
    agent: { windowMs: 60 * 1000, max: 180 },
    generate: { windowMs: 60 * 1000, max: 240 }
  }
};
