'use strict';
const fs = require('fs');
const config = require('../config');
const { buildSeed } = require('./seed');

let db = null;

function load() {
  fs.mkdirSync(config.DATA_DIR, { recursive: true });
  if (fs.existsSync(config.DB_FILE)) {
    const raw = fs.readFileSync(config.DB_FILE, 'utf8');
    db = JSON.parse(raw);
    const seed = buildSeed();
    // 向后兼容：补齐新增的顶层集合
    for (const k of Object.keys(seed)) {
      if (db[k] === undefined) db[k] = seed[k];
    }
  } else {
    db = buildSeed();
    save();
  }
  return db;
}

function get() {
  if (!db) load();
  return db;
}

let saveTimer = null;
function save() {
  if (!db) return;
  const tmp = config.DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, config.DB_FILE);
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; save(); }, 60);
}

function replace(next) {
  db = next;
  save();
}

module.exports = { load, get, save, scheduleSave, replace };
