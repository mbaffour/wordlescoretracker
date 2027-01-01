const test = require('node:test'), assert = require('node:assert/strict');
require('../config.js');

test('config holds only a public key', () => {
  const { url, key } = globalThis.DUEL_CONFIG;
  assert.equal(!url, !key, 'set both url and key, or neither');
  if (!url) return;
  assert.match(url, /^https:\/\/[a-z0-9-]+\.supabase\.co$/);
  if (key.startsWith('eyJ')) assert.equal(JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role, 'anon');
  else assert.match(key, /^sb_publishable_/);
});
