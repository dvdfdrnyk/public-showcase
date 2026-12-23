// Demo-only roster for the in-app account picker (the demo "login" panel).
//
// These mirror the API's seeded roster (`GET /dev/roster`) + the
// `DEMO_BEARER_TOKENS` map. The app does not call the API's local-only dev
// routes, so the list is hard-coded here as a demo-only convenience. The
// bearer token is derived from the userId: the local stack registers the
// published demo tokens as `demo-token-<state>` for users `demo-<state>`
// (local demo values, refused by the API in production; see the card app's
// Security model in PROJECT-DETAILS.md).
//
// `hint` is the EXPECTED seeded verdict (stable demo seeds) shown as context in
// the picker, matching the dev/ops monitor overview; the live numbers render
// once you're inside the app. The figures match the portfolio copy's local
// stack (fixture market data), whose seed step prints the same table.

export type DemoConnection = "connected" | "unconnected" | "ineligible";

export interface DemoAccount {
  userId: string;
  label: string;
  connection: DemoConnection;
  /** Expected seeded verdict, shown as picker context. */
  hint: string;
}

/** Derive the bearer token from the userId (`demo-X` → `demo-token-X`). */
export function tokenForUser(userId: string): string {
  return userId.replace(/^demo-/, "demo-token-");
}

export const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    userId: "demo-eligible-low",
    label: "Eligible — Low",
    connection: "connected",
    hint: "$16,284 · 12% APR · LTV 30%",
  },
  {
    userId: "demo-eligible-med",
    label: "Eligible — Medium",
    connection: "connected",
    hint: "$53,229 · 12% APR · LTV 33%",
  },
  {
    userId: "demo-eligible-high",
    label: "Eligible — High",
    connection: "connected",
    hint: "$116,877 · 12% APR · LTV 33%",
  },
  {
    userId: "demo-eligible-critical",
    label: "Eligible — Critical",
    connection: "connected",
    hint: "$266,149 · 12% APR · LTV 33%",
  },
  {
    userId: "demo-unconnected",
    label: "Unconnected — Eligible (Primary)",
    connection: "unconnected",
    hint: "$1,500 · 30% APR · connect to drop to 12%",
  },
  {
    userId: "demo-unconnected-eligible-1",
    label: "Unconnected — Eligible (1)",
    connection: "unconnected",
    hint: "$1,500 · 30% APR · connect a brokerage to drop to 12%",
  },
  {
    userId: "demo-unconnected-eligible-2",
    label: "Unconnected — Eligible (2)",
    connection: "unconnected",
    hint: "$1,500 · 30% APR · connect a brokerage to drop to 12%",
  },
  {
    userId: "demo-ineligible",
    label: "Ineligible (generic denial)",
    connection: "ineligible",
    hint: "generic access-denied state",
  },
  {
    userId: "demo-multi-account",
    label: "Multi-account (aggregated)",
    connection: "connected",
    hint: "$52,728 · 12% APR · LTV 35% · 2 brokerages",
  },
];
