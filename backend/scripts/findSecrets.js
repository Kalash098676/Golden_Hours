// Looks for passwords and keys in the files that Git knows. Prints where, never
// what. Run: npm run find:secrets, or with "-- --history" for every old version.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const KINDS = {
  'private key': /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  'database address with a password': /mongodb(?:\+srv)?:\/\/[^\s:/@'"`<>]+:(?!<|\$|\*|password|PASSWORD|secret)[^\s@'"`<>]{4,}@(?!127\.0\.0\.1|localhost)/,
  'chat webhook': /https:\/\/(?:hooks\.slack\.com\/services\/T[A-Z0-9]{6,}|discord(?:app)?\.com\/api\/webhooks\/\d{10,})\//,
  'GitHub token': /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})/,
  'AWS key': /\bAKIA[0-9A-Z]{16}\b/,
  'Google key': /\bAIza[0-9A-Za-z_-]{35}\b/,
  'API key': /\bsk-[A-Za-z0-9_-]{32,}/,
  'signed login': /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{20,}/,
  'filled-in setting': /^\s*(?:JWT_SECRET|BACKUP_PASSWORD|TRACKER_SECRET|SEED_[A-Z]+_PASSWORD|MONGODB_URI|ALERT_WEBHOOK_URL)=(?!mongodb:\/\/(?:127|localhost)|<|\$)[^\s#'"`|]{8,}/,
};

/** The kinds of secret in a line. */
export const secretsIn = (line) => Object.entries(KINDS).filter(([, pattern]) => pattern.test(line)).map(([kind]) => kind);

/** Files with this name never belong in Git. */
export const isSecretFile = (name) => /(^|\/)\.env(?!\.example$)(\..+)?$|\.(pem|p12|pfx|key)$|(^|\/)credentials\.json$/.test(name);

function main() {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 2 ** 30 });
  const root = git('rev-parse', '--show-toplevel').trim();
  const found = [];
  const check = (text, where) => text.split('\n').forEach((line, i) => secretsIn(line).forEach((kind) => found.push(`${where(i)}: ${kind}`)));
  const files = git('-C', root, 'ls-files', '-z').split('\0').filter(Boolean);
  for (const file of files) {
    if (isSecretFile(file)) found.push(`${file}: this file must not be in Git`);
    const bytes = readFileSync(`${root}/${file}`);
    if (!bytes.subarray(0, 8000).includes(0)) check(bytes.toString('utf8'), (i) => `${file}:${i + 1}`);
  }
  if (process.argv.includes('--history')) {
    for (const file of new Set(git('-C', root, 'log', '--all', '--name-only', '--format=').split('\n'))) if (isSecretFile(file)) found.push(`history: ${file}`);
    let commit = '';
    for (const line of git('-C', root, 'log', '--all', '-p', '--no-color', '--format=commit %h').split('\n')) {
      if (line.startsWith('commit ')) commit = line;
      else if (line.startsWith('+')) secretsIn(line.slice(1)).forEach((kind) => found.push(`${commit}: ${kind}`));
    }
  }
  console.log(found.length > 0 ? `Possible secrets:\n${[...new Set(found)].join('\n')}` : `No known kind of secret in ${files.length} files.`);
  process.exitCode = found.length > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
