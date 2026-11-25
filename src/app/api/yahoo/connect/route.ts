import { z } from "zod";
import { connectYahoo, YahooError } from "@/lib/yahoo/oauth";

const Body = z.object({ code: z.string().trim().min(4).max(200).regex(/^[A-Za-z0-9._~-]+$/, "That doesn't look like a Yahoo code.") });

/** Exchange the code Yahoo shows after "Allow" for a saved (server-side) login. */
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Bad request" }, { status: 400 });
  try {
    await connectYahoo(parsed.data.code);
    return Response.json({ ok: true });
  } catch (e) {
    const status = e instanceof YahooError ? e.status : 502;
    return Response.json({ error: e instanceof Error ? e.message : "Couldn't connect Yahoo" }, { status });
  }
}
