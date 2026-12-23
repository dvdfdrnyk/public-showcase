import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { login } from "@/lib/api";
import { ApiError } from "@/lib/api";
import { setToken } from "@/lib/apiConfig";
import { DEMO_ACCOUNTS, demoLoginsEnabled } from "@/lib/demoAccounts";

// Screen: Login (Plan 10-15). Email + password -> POST /auth/login -> persist the JWT
// (apiConfig.setToken) -> into the app. react-hook-form + zod validate before the exchange. The
// dark institutional register: a single centered Charcoal card on Midnight, the 23 STREET wordmark
// placeholder above. ALL color from token utility classes.
//
// Demo account picker (VITE_SUS_DEMO_LOGINS): when enabled the screen lists the seeded accounts as
// one-click sign-ins (no typing) so a fresh demo start is a matter of clicks. Each button runs the
// SAME real /auth/login exchange the manual form does. Builds on the sign-out + global 401->login
// hardening (App.tsx / apiConfig).

const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

type LoginValues = z.infer<typeof loginSchema>;

// Sentinel pending-id for the manual form (account buttons use their email as the id).
const FORM_ID = "__form__";

export default function Login() {
  const [authError, setAuthError] = useState<string | null>(null);
  // Which sign-in is in flight (an account email, or FORM_ID) — disables every control + labels the
  // active one "Signing in". A successful sign-in full-reloads, so it never needs clearing on success.
  const [pendingId, setPendingId] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  /**
   * The single sign-in path shared by the manual form and every demo account button: exchange
   * email+password for a JWT, persist it, then FULL-RELOAD into the app so every React Query cache
   * and the SSE stream re-initialise under the new token (clean state when switching demo accounts —
   * mirrors the standard-card SignIn picker). A 401 surfaces inline (no redirect), anything else is a
   * generic notice.
   */
  async function signInWith(email: string, password: string, id: string) {
    if (pendingId) return;
    setAuthError(null);
    setPendingId(id);
    try {
      const { token } = await login(email, password);
      setToken(token);
      window.location.assign("/dashboard");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthError("Email or password is incorrect.");
      } else {
        setAuthError("Sign in is unavailable right now. Try again shortly.");
      }
      setPendingId(null);
    }
  }

  const busy = pendingId !== null;

  return (
    <div className="flex min-h-full items-center justify-center bg-midnight p-8">
      <div className="w-full max-w-sm">
        {/* The 23 STREET wordmark renders from SVG only; placeholder box until it is wired in. */}
        <div className="mx-auto mb-10 h-6 w-[120px] border border-ash" aria-label="23 STREET" />
        <div className="rounded-md border border-ash bg-charcoal p-8">
          <p className="mb-2 text-[11px] uppercase tracking-[0.2em] text-stone">
            Standard Underwriting System
          </p>
          <h1 className="font-display text-2xl font-normal text-ivory">Sign in</h1>

          {/* Demo account picker (gated): one click, no typing. */}
          {demoLoginsEnabled() ? (
            <div className="mt-6">
              <p className="mb-3 text-[11px] uppercase tracking-[0.14em] text-stone">
                Demo accounts, one click to sign in
              </p>
              <div className="flex flex-col gap-2">
                {DEMO_ACCOUNTS.map((acct) => {
                  const signingIn = pendingId === acct.email;
                  return (
                    <button
                      key={acct.email}
                      type="button"
                      onClick={() => void signInWith(acct.email, acct.password, acct.email)}
                      disabled={busy}
                      aria-label={`Sign in as ${acct.roleLabel} of ${acct.org} (${acct.email})`}
                      className="w-full rounded-md border border-ash bg-midnight px-3.5 py-3 text-left transition-colors hover:border-stone disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="rounded border border-ash px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em] text-stone">
                              {acct.roleLabel}
                            </span>
                            <span className="truncate text-[13px] text-ivory">{acct.org}</span>
                          </div>
                          <div className="mt-1 truncate font-mono text-[11px] text-stone">
                            {acct.email}
                          </div>
                          <div className="mt-0.5 text-[11px] text-stone">{acct.hint}</div>
                        </div>
                        <span className="flex-shrink-0 text-[11px] text-stone">
                          {signingIn ? "Signing in" : "Sign in"}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Divider into the manual form. */}
              <div className="my-6 flex items-center gap-3">
                <span className="h-px flex-1 bg-ash" />
                <span className="text-[10px] uppercase tracking-[0.14em] text-stone">
                  or use email and password
                </span>
                <span className="h-px flex-1 bg-ash" />
              </div>
            </div>
          ) : null}

          <form
            onSubmit={handleSubmit((v) => signInWith(v.email, v.password, FORM_ID))}
            className="mt-6 flex flex-col gap-5"
            noValidate
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" autoComplete="email" {...register("email")} />
              {errors.email ? <p className="text-[13px] text-error">{errors.email.message}</p> : null}
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                {...register("password")}
              />
              {errors.password ? (
                <p className="text-[13px] text-error">{errors.password.message}</p>
              ) : null}
            </div>

            {authError ? <p className="text-[13px] text-error">{authError}</p> : null}

            <Button type="submit" disabled={busy}>
              {pendingId === FORM_ID ? "Signing in" : "Sign in"}
            </Button>
          </form>
        </div>
        <p className="mt-6 text-center text-[13px] text-stone">
          Internal testing access only.
        </p>
      </div>
    </div>
  );
}
