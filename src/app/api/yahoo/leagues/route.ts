import { connection } from "next/server";
import { yahooMyLeagues } from "@/lib/yahoo/league";
import { YahooError } from "@/lib/yahoo/oauth";

/** The connected Yahoo account's NFL leagues this season. */
export async function GET() {
  await connection();
  try {
    return Response.json({ leagues: await yahooMyLeagues() });
  } catch (e) {
    const status = e instanceof YahooError ? e.status : 502;
    return Response.json({ error: e instanceof Error ? e.message : "Couldn't load Yahoo leagues" }, { status });
  }
}
