// The build-secret scanner (#487, #917): nothing credential-shaped may reach a shipped bundle, while the
// publishable (anon) Supabase key is public by design and stays allowed. Every fake credential below is
// assembled from parts at runtime, so no credential-shaped literal is written in this file.
import { ok, done } from './_ok';
import { findSecrets } from '../../scripts/check-build-secrets.mjs';

const join = (...parts: string[]) => parts.join('');
const fill = (ch: string, n: number) => ch.repeat(n);
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (role: string) =>
  join(b64({ alg: 'HS256', typ: 'JWT' }), '.', b64({ role, iss: 'supabase' }), '.', fill('s', 24));

ok('clean bundle text passes', findSecrets('const url = "https://example.supabase.co"; // publishable key below').length === 0);
ok('the publishable anon key is allowed', findSecrets(`key = "${jwt('anon')}"`).length === 0);
ok(
  'a service-role key is flagged by label',
  findSecrets(`key = "${jwt('service_role')}"`).join() === 'Supabase service-role key',
);
ok('a malformed JWT-shaped string is not flagged', findSecrets(join('eyJ', fill('a', 12), '.eyJ', fill('b', 12), '.', fill('c', 12))).length === 0);

const cases: Array<[string, string]> = [
  ['Anthropic API key', join('sk', '-ant-', fill('a', 24))],
  ['OpenRouter API key', join('sk', '-or-', fill('b', 24))],
  ['GitHub token', join('gh', 'p_', fill('c', 32))],
  ['GitHub token', join('github', '_pat_', fill('d', 44))],
  ['AWS access key', join('AK', 'IA', fill('E', 16))],
  ['Google API key', join('AI', 'za', fill('f', 35))],
  ['Slack token', join('xo', 'xb-', fill('1', 12))],
  ['Private key', join('-----BEGIN ', 'PRIVATE', ' KEY-----')],
  ['Private key', join('-----BEGIN ', 'EC PRIVATE', ' KEY-----')],
  ['Supabase secret key', join('sb', '_secret_', fill('g', 24))],
];
for (const [label, fake] of cases) {
  const found = findSecrets(`bundle text ${fake} more text`);
  ok(`${label} is flagged, by label only`, found.join() === label && !found.join().includes(fake));
}

ok(
  'several secrets in one file are all named',
  findSecrets(join('sk', '-ant-', fill('a', 24), ' ', 'AK', 'IA', fill('E', 16))).length === 2,
);
ok('short lookalikes are not flagged', findSecrets(join('sk', '-ant-', 'short', ' ', 'AK', 'IA', 'SHORT')).length === 0);

done();
