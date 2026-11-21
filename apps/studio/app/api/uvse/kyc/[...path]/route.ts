import { proxyKycRequest } from "../../../../../sanity/kyc/proxy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Context = { params: Promise<{ path: string[] }> };

async function handle(request: Request, context: Context) {
  const { path } = await context.params;
  return proxyKycRequest(request, path, {
    apiBaseUrl: process.env.UVSE_KYC_API_BASE_URL,
  });
}

export const GET = handle;
export const POST = handle;
