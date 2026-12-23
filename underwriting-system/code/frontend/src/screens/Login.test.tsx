import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";

import Login from "@/screens/Login";

// Login demo-account picker (gated on VITE_SUS_DEMO_LOGINS). The picker is a one-click sign-in
// convenience for demos; these assert it lists the seeded roster when enabled and stays hidden
// (manual form only) when off, so a production build never surfaces seeded credentials.

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Login demo account picker", () => {
  it("lists the four seeded accounts when VITE_SUS_DEMO_LOGINS is on", () => {
    vi.stubEnv("VITE_SUS_DEMO_LOGINS", "true");
    render(<Login />);

    expect(screen.getByText("Demo accounts, one click to sign in")).toBeInTheDocument();
    // All four seeded emails render.
    expect(screen.getByText("admin.a@example.test")).toBeInTheDocument();
    expect(screen.getByText("rep.a@example.test")).toBeInTheDocument();
    expect(screen.getByText("admin.b@example.test")).toBeInTheDocument();
    expect(screen.getByText("rep.b@example.test")).toBeInTheDocument();
    // Both orgs are labelled.
    expect(screen.getAllByText("Northgate Holdings").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Westbrook Holdings").length).toBeGreaterThan(0);
    // Four one-click sign-in buttons (the manual submit button's name is just "Sign in").
    expect(screen.getAllByRole("button", { name: /^Sign in as/ })).toHaveLength(4);
  });

  it("hides the picker when the flag is off (manual form only)", () => {
    render(<Login />);

    expect(screen.queryByText("Demo accounts, one click to sign in")).not.toBeInTheDocument();
    expect(screen.queryByText("admin.a@example.test")).not.toBeInTheDocument();
    // The manual email/password form is still present.
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
  });
});
