import { handleFlowRequest } from "@uvse/web-kyc/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handle(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return handleFlowRequest(request, path, "client", {
    origin: process.env.UVSE_WEB_ORIGIN,
    api: process.env.UVSE_API_INTERNAL_URL,
    key: process.env.UVSE_WEB_FLOW_KEY,
    allowLoopback: process.env.NODE_ENV === "development",
  });
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
