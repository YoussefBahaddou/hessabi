export const dynamic = 'force-dynamic';

export function GET(): Response {
  return Response.json(
    {
      status: 'ok',
      service: 'hessabi-web',
      commit: process.env.APP_COMMIT_SHA ?? 'local',
      region: process.env.VERCEL_REGION ?? 'local',
      time: new Date().toISOString(),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
