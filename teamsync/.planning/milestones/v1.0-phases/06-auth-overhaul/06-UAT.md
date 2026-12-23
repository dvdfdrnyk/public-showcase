---
status: complete
phase: 06-auth-overhaul
source: 06-01-SUMMARY.md, 06-02-SUMMARY.md, 06-03-SUMMARY.md, 06-04-SUMMARY.md, 06-05-SUMMARY.md, 06-06-SUMMARY.md, 06-07-SUMMARY.md
started: 2026-03-18T08:00:00Z
updated: 2026-03-18T09:30:00Z
---

## Current Test
<!-- OVERWRITE each test - shows where we are -->

[testing complete]

## Tests

### 1. Cold Start Smoke Test
expected: Kill any running server. Clear ephemeral state. From code/, run `npm run migrate:auth` — confirm "Migration complete" output. Then run `npm run dev`. Server boots without errors and http://localhost:3000/login loads successfully.
result: pass

### 2. Middleware redirect
expected: Open a fresh private browser window (no cookies). Navigate to http://localhost:3000/projects. You should be redirected to /login — not a blank page, not the projects page.
result: pass

### 3. Registration flow
expected: On /register, fill in Name=Test User, Email=test@example.com, Password=testpass123. Click Create account. You should be redirected to /pending with an "awaiting approval" message and the host email visible on the page.
result: pass
note: "Tested with a fresh email (prior test@example.com had a non-active status from a previous run). Registration and /pending redirect work correctly."

### 4. Host login
expected: Go to /login, enter your HOST_EMAIL + SEED_PASSWORD. You should be redirected to /projects with the nav bar visible and your profile initials shown in the top right.
result: pass

### 5. Host admin panel
expected: Go to /settings. A "Team Management" section should be visible (below Notifications). The Pending tab should show "Test User" with Approve and Deny buttons. The Active tab should show your host account with no action buttons on your own row. Click Approve on Test User — Test User should move out of the Pending tab and a toast "Account updated." should appear.
result: pass

### 6. Approved user login
expected: In a second private browser window, go to /login and log in as test@example.com + testpass123. You should be redirected to /projects with the full nav bar visible.
result: pass

### 7. Logout and denylist
expected: While logged in as Test User, open the profile dropdown. A "Log out" button should be visible with red text. Click it — you should be redirected to /login and the cookie should be cleared. Then navigate directly to /projects. You should be redirected back to /login (the token was revoked and is on the denylist).
result: pass

### 8. Suspension takes immediate effect
expected: Log back in as Test User (test@example.com). While that session is active, in another window log in as host. Go to /settings → Team Management → Active tab → Suspend Test User. Return to the Test User browser window and try to navigate to /projects or take any action. You should see a 401 from the API or get redirected to /login?error=suspended immediately.
result: pass

### 9. Denied/existing email rejected on re-register
expected: On /register, try to register again with test@example.com. You should see an error: "An account with this email already exists" (does not reveal denied/suspended status).
result: pass

### 10. Non-host sees no Team Management
expected: Log in as Test User (reactivate first if needed). Go to /settings. The "Team Management" section should NOT be visible.
result: pass

### 11. Auth pages have no nav
expected: While logged out, visit /login, /register, and /pending. None of these pages should show the AppShell nav bar (Projects, Team, Inbox, Digest links) — they should be clean standalone dark-theme pages.
result: pass

## Summary

total: 11
passed: 11
issues: 0
pending: 0
skipped: 0

## Gaps

[none yet]
