// Current-user role hook (Plan 10-15). The rep/admin role gates the admin-only Lenders
// criteria editor (T-10-64). The role comes from the JWT in live mode; the API also enforces
// @Roles('admin') on the criteria routes (10-10) so a UI bypass still 403s — this gate is
// defense in depth, never the sole control.
//
// In seed mode (no token) the role defaults to 'admin' so the visual-fidelity sweep can see
// the criteria editor. Live mode decodes the role claim from the bearer's JWT payload.

import { getToken } from "./apiConfig";
import { isLiveMode } from "./dataSource";

export type Role = "rep" | "admin";

/** Decode the `role` claim from a JWT payload (no signature check — display gating only). */
function roleFromToken(token: string): Role | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    const json = JSON.parse(
      atob(payload.replace(/-/g, "+").replace(/_/g, "/")),
    ) as { role?: string };
    return json.role === "admin" ? "admin" : json.role === "rep" ? "rep" : null;
  } catch {
    return null;
  }
}

/** The current user's role. Seed mode defaults to admin; live mode reads the JWT role claim. */
export function useCurrentRole(): Role {
  if (!isLiveMode()) return "admin";
  const token = getToken();
  if (!token) return "rep";
  return roleFromToken(token) ?? "rep";
}
