import { connection } from "next/server";
import { yahooAuthorizeUrl, yahooConfigured, yahooConnected } from "@/lib/yahoo/oauth";

/** Whether Yahoo is set up (.env keys) and connected (a saved login), plus the sign-in link. */
export async function GET() {
  await connection();
  const configured = yahooConfigured();
  return Response.json({
    configured,
    connected: configured && (await yahooConnected()),
    authorizeUrl: configured ? yahooAuthorizeUrl() : null,
  });
}
