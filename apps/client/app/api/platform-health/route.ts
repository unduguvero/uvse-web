import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(): Promise<NextResponse> {
  const baseUrl = process.env.UVSE_API_INTERNAL_URL?.trim();
  if (!baseUrl) {
    return NextResponse.json(
      { status: "not_configured" },
      { status: 503, headers: NO_STORE },
    );
  }

  try {
    const response = await fetch(new URL("/health/live", baseUrl), {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    return NextResponse.json(
      { status: response.ok ? "reachable" : "unavailable" },
      { status: response.ok ? 200 : 503, headers: NO_STORE },
    );
  } catch {
    return NextResponse.json(
      { status: "unavailable" },
      { status: 503, headers: NO_STORE },
    );
  }
}
