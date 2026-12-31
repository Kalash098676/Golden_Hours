import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSecretFile, secretsIn } from '../scripts/findSecrets.js';

// Put together here, so that this file itself holds nothing that looks real.
const fake = (...parts) => parts.join('');

test('known kinds of secrets are found', () => {
  for (const line of [
    fake('-----BEGIN RSA PRIVATE', ' KEY-----'), fake('uri = "mongodb+srv://', 'user:Abcd1234@cluster0.example.net/db"'), fake('https://discord.com/api/', 'webhooks/123456789012345/abc'),
    fake('gh', 'p_', 'a'.repeat(36)), fake('AK', 'IA', 'A1B2C3D4E5F6G7H8'), fake('JWT_', 'SECRET=', 'k'.repeat(48)), fake('SEED_ADMIN_', 'PASSWORD=Abcdefgh12'),
  ]) assert.equal(secretsIn(line).length > 0, true, line.slice(0, 12));
});

test('examples and empty settings are fine', () => {
  for (const line of ['JWT_SECRET=', 'SEED_ADMIN_PASSWORD=', 'mongodb://127.0.0.1:27017', 'mongodb+srv://<user>:<password>@cluster', 'the value after `SEED_ADMIN_PASSWORD=`', 'MONGODB_URI=mongodb://127.0.0.1:27017']) {
    assert.deepEqual(secretsIn(line), [], line);
  }
});

test('files that never belong in Git', () => {
  for (const name of ['backend/.env', '.env.backup.local', 'a/server.pem', 'credentials.json']) assert.ok(isSecretFile(name), name);
  for (const name of ['backend/.env.example', 'src/keyboard.js', 'environment.js']) assert.ok(!isSecretFile(name), name);
});
