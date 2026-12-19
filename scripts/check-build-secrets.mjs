#!/usr/bin/env node
// No secret in what we ship (#487). Scans built folders (default: dist and artifact, whichever exist) for
// credentials that must never reach a browser: a Supabase service-role key (any JWT whose payload says
// role service_role), Anthropic, OpenRouter and GitHub tokens, cloud keys and private keys. The publishable
// (anon) Supabase key is public by design and allowed.
//
//   node scripts/check-build-secrets.mjs [folder ...]
//
// Exits 1 and names the file (never the value) when something is found.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const TEXT = new Set(['.html', '.js', '.mjs', '.cjs', '.css', '.json', '.map', '.txt', '.svg', '.webmanifest', '.xml', '']);
const PATTERNS = [
  ['Anthropic API key', /sk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenRouter API key', /sk-or-[A-Za-z0-9_-]{20,}/],
  ['GitHub token', /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['Private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |)PRIVATE KEY-----/],
  ['Supabase secret key', /\bsb_secret_[A-Za-z0-9_-]{20,}/],
];
const JWT = /eyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g;

function serviceRoleJwt(text) {
  for (const m of text.matchAll(JWT)) {
    try {
      const payload = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'));
      if (payload && payload.role === 'service_role') return true;
    } catch {
      /* not a JWT we can read */
    }
  }
  return false;
}

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) yield* files(p);
    else if (TEXT.has(extname(name).toLowerCase()) && s.size < 64 * 1024 * 1024) yield p;
  }
}

export function findSecrets(text) {
  const out = [];
  for (const [label, re] of PATTERNS) if (re.test(text)) out.push(label);
  if (serviceRoleJwt(text)) out.push('Supabase service-role key');
  return out;
}

const isMain = !!process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const args = process.argv.slice(2);
  const dirs = (args.length ? args : ['dist', 'artifact']).filter((d) => existsSync(d));
  if (!dirs.length) {
    console.log('check-build-secrets: no built folder found (run pnpm build or pnpm build:artifact first)');
    process.exit(0);
  }
  let bad = 0;
  let n = 0;
  for (const d of dirs) {
    for (const f of files(d)) {
      n++;
      const hits = findSecrets(readFileSync(f, 'utf8'));
      for (const h of hits) {
        bad++;
        console.error(`::error file=${f}::${h} found in a built file. Remove it from the build; never ship secrets to the browser.`);
      }
    }
  }
  if (bad) process.exit(1);
  console.log(`check-build-secrets: ${n} files in ${dirs.join(', ')}, no secrets found`);
}
