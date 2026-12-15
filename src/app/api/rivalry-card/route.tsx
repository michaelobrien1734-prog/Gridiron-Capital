import { isLeagueId } from "@/lib/league/ids";
import { ImageResponse } from "next/og";
import { rivalry } from "@/lib/history/rivalry";
import { historyGames, loadHistory, managerNames } from "@/lib/history/service";

/** Shareable rivalry card (1200×630 PNG). Built only from imported head-to-head records. */
export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const leagueId = sp.get("league");
  const demo = sp.get("demo") === "1";
  const a = sp.get("a") ?? "";
  const b = sp.get("b") ?? "";
  if (!demo && !isLeagueId(leagueId)) return new Response("Bad request", { status: 400 });
  const h = await loadHistory(leagueId, demo);
  if (!h) return new Response("No history", { status: 404 });
  const names = managerNames(h);
  const r = rivalry(historyGames(h), a, b);
  if (!r.meetings.length) return new Response("These managers haven't played", { status: 404 });
  const label = (k: string) => names.get(k)?.team ?? names.get(k)?.name ?? "Team";
  const last = r.meetings[r.meetings.length - 1];

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#09090b", color: "#fafafa", padding: 56, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 26, color: "#86cc45", letterSpacing: 4 }}>
          <span>THE GRIDIRON CAPITAL · RIVALRY</span>
          <span style={{ color: "#a1a1aa" }}>{demo ? "DEMO DATA" : h.leagueName}</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 60 }}>
          <div style={{ display: "flex", flexDirection: "column", width: 440 }}>
            <span style={{ fontSize: 52, fontWeight: 800 }}>{label(r.a)}</span>
            <span style={{ fontSize: 30, color: "#a1a1aa" }}>{names.get(r.a)?.name ?? ""}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <span style={{ fontSize: 110, fontWeight: 800 }}>{`${r.aWins}–${r.bWins}${r.ties ? `–${r.ties}` : ""}`}</span>
            <span style={{ fontSize: 26, color: "#a1a1aa" }}>all-time</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", width: 440 }}>
            <span style={{ fontSize: 52, fontWeight: 800, textAlign: "right" }}>{label(r.b)}</span>
            <span style={{ fontSize: 30, color: "#a1a1aa" }}>{names.get(r.b)?.name ?? ""}</span>
          </div>
        </div>
        <div style={{ display: "flex", gap: 24, marginTop: "auto", fontSize: 28 }}>
          {[
            ["Rivalry score", `${r.score}/100`],
            ["Avg margin", r.avgMargin.toFixed(1)],
            ["Closest", r.closest ? `${r.closest.margin.toFixed(1)} (${r.closest.season} wk ${r.closest.week})` : "—"],
            ["Upsets", String(r.upsets)],
            ["Last meeting", `${last.aPts.toFixed(1)}–${last.bPts.toFixed(1)}`],
          ].map(([k, v]) => (
            <div key={k} style={{ display: "flex", flexDirection: "column", background: "#18181b", borderRadius: 16, padding: "18px 22px" }}>
              <span style={{ color: "#a1a1aa", fontSize: 20 }}>{k}</span>
              <span style={{ fontWeight: 700 }}>{v}</span>
            </div>
          ))}
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
