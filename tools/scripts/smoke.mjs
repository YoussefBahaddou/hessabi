// Post-deployment smoke test (ADR-0005). Node only, no dependency. Run from anywhere:
//   node tools/scripts/smoke.mjs <baseUrl>
//
// Calls GET <baseUrl>/api/health and passes only when the answer is HTTP 200 with
// status "ok", checks.database "ok", region "fra1" and commit === EXPECTED_COMMIT.
// Retries up to 6 times with exponential backoff (2, 4, 8, 16, 32 s) because the Neon
// compute may be waking up (cold start) or the production alias may still be moving.
//
// Environment:
//   EXPECTED_COMMIT                  required: the full commit SHA the deployment must report
//   VERCEL_AUTOMATION_BYPASS_SECRET  optional: sent as the x-vercel-protection-bypass header
//                                    (preview and deployment URLs are behind Vercel
//                                    Authentication). It is never printed.
//
// Prints one line per failed attempt and one final "smoke PASS" or "smoke FAIL" line.
// Exit codes: 0 pass, 1 fail, 2 usage error.

const EXPECTED_REGION = 'fra1';
const MAX_ATTEMPTS = 6;
const FIRST_DELAY_MS = 2000;
const REQUEST_TIMEOUT_MS = 15000;

function usage(message) {
  console.error(`smoke: ${message}`);
  console.error('usage: EXPECTED_COMMIT=<sha> node tools/scripts/smoke.mjs <baseUrl>');
  process.exit(2);
}

const baseArg = process.argv[2];
if (!baseArg) usage('missing <baseUrl>');

let healthUrl;
try {
  const base = new URL(baseArg);
  const local = base.hostname === 'localhost' || base.hostname === '127.0.0.1';
  if (base.protocol !== 'https:' && !(local && base.protocol === 'http:')) {
    usage('the base URL must use https (http is accepted for localhost only)');
  }
  healthUrl = new URL('/api/health', base);
} catch {
  usage('the base URL is not a valid URL');
}

const expectedCommit = process.env.EXPECTED_COMMIT ?? '';
if (!/^[0-9a-f]{40}$/.test(expectedCommit)) {
  usage('EXPECTED_COMMIT must be a full 40-character commit SHA');
}

const headers = { accept: 'application/json', 'cache-control': 'no-cache' };
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET ?? '';
if (bypass !== '') headers['x-vercel-protection-bypass'] = bypass;

/** One request. Resolves to { ok: true, ... } or { ok: false, reason }. Never throws. */
async function probe() {
  const started = performance.now();
  let response;
  try {
    // redirect "manual": a redirect (for example to the Vercel login page) is a failure,
    // and the bypass header is never forwarded to another host.
    response = await fetch(healthUrl, {
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : 'Error';
    return { ok: false, reason: `request failed (${name})` };
  }
  const latencyMs = Math.round(performance.now() - started);
  const vercelId = response.headers.get('x-vercel-id') ?? 'none';
  const text = await response.text().catch(() => '');

  if (response.status !== 200) {
    return { ok: false, reason: `HTTP ${response.status}`, latencyMs, vercelId };
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'the body is not JSON', latencyMs, vercelId };
  }
  const problems = [];
  if (body?.status !== 'ok') problems.push(`status=${String(body?.status)}`);
  if (body?.checks?.database !== 'ok') problems.push(`database=${String(body?.checks?.database)}`);
  if (body?.region !== EXPECTED_REGION) problems.push(`region=${String(body?.region)}`);
  if (body?.commit !== expectedCommit) problems.push(`commit=${String(body?.commit)}`);
  if (problems.length > 0) {
    return { ok: false, reason: `unexpected ${problems.join(' ')}`, latencyMs, vercelId };
  }
  return { ok: true, latencyMs, vercelId, body };
}

const startedAt = performance.now();
let last;
for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
  last = await probe();
  if (last.ok) {
    const { body } = last;
    const elapsedMs = Math.round(performance.now() - startedAt);
    console.log(
      `smoke PASS ${healthUrl.origin} status=${body.status} database=${body.checks.database} ` +
        `region=${body.region} commit=${body.commit} x-vercel-id=${last.vercelId} ` +
        `attempts=${attempt} latency=${last.latencyMs}ms elapsed=${elapsedMs}ms`,
    );
    process.exit(0);
  }
  const timing = last.latencyMs === undefined ? '' : ` latency=${last.latencyMs}ms`;
  console.log(`smoke attempt ${attempt}/${MAX_ATTEMPTS}: ${last.reason}${timing}`);
  if (attempt < MAX_ATTEMPTS) {
    await new Promise((resolve) => setTimeout(resolve, FIRST_DELAY_MS * 2 ** (attempt - 1)));
  }
}

const elapsedMs = Math.round(performance.now() - startedAt);
console.log(
  `smoke FAIL ${healthUrl.origin} after ${MAX_ATTEMPTS} attempts (${elapsedMs}ms): ${last.reason} ` +
    `x-vercel-id=${last.vercelId ?? 'none'}`,
);
process.exit(1);
