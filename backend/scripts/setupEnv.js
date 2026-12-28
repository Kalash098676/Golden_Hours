// Creates backend/.env if it is missing and fills in empty secrets with random
// values. It never changes a value that is already there. Run: npm run setup:env

import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const ENV_FILE = new URL('../.env', import.meta.url);
const EXAMPLE_FILE = new URL('../.env.example', import.meta.url);
const SECRETS = {
  JWT_SECRET: () => randomBytes(48).toString('base64url'),
  SEED_ADMIN_PASSWORD: () => randomBytes(9).toString('base64url'),
  SEED_DISPATCHER_PASSWORD: () => randomBytes(9).toString('base64url'),
  SEED_DRIVER_PASSWORD: () => randomBytes(9).toString('base64url'),
};

const example = await readFile(EXAMPLE_FILE, 'utf8');
let text = await readFile(ENV_FILE, 'utf8').catch((error) => {
  if (error.code === 'ENOENT') return example;
  throw error;
});

const added = [];
for (const [name, create] of Object.entries(SECRETS)) {
  const line = new RegExp(`^${name}=(.*)$`, 'm');
  const match = line.exec(text);
  if (match?.[1].trim()) continue; // already set
  text = match ? text.replace(line, `${name}=${create()}`) : `${text.trimEnd()}\n${name}=${create()}\n`;
  added.push(name);
}
await writeFile(ENV_FILE, text);
console.log(added.length > 0 ? `Added to backend/.env: ${added.join(', ')}` : 'backend/.env already has every secret.');
