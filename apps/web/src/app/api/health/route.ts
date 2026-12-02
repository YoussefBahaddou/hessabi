import { db } from '@/server/db';

// pg (node-postgres) needs the Node.js runtime, and the answer must never be cached.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DATABASE_TIMEOUT_MS = 3000;

/** Reads `app_meta.schema_baseline` as `hessabi_app`; rejects after 3 s. */
async function readSchemaBaseline(): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error('timeout'));
    }, DATABASE_TIMEOUT_MS);
  });
  try {
    const row = await Promise.race([
      db().appMeta.findUnique({ where: { key: 'schema_baseline' } }),
      timeout,
    ]);
    return row?.value ?? null;
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(): Promise<Response> {
  let schema: string | null = null;
  let database: 'ok' | 'error' = 'error';
  try {
    schema = await readSchemaBaseline();
    database = schema === null ? 'error' : 'ok';
  } catch {
    // Generic on purpose: the error may carry connection details (context section 6).
    console.error('health: database check failed');
  }

  return Response.json(
    {
      status: database === 'ok' ? 'ok' : 'error',
      service: 'hessabi-web',
      commit: process.env.APP_COMMIT_SHA ?? 'local',
      region: process.env.VERCEL_REGION ?? 'local',
      checks: { database },
      schema,
    },
    { status: database === 'ok' ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
}
