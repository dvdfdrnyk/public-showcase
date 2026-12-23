---
phase: 1
slug: foundation
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-13
---

# Phase 1 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest 2.x |
| **Config file** | `vitest.config.ts` — Wave 0 creates this |
| **Quick run command** | `npx vitest run --reporter=verbose` |
| **Full suite command** | `npx vitest run` |
| **Estimated runtime** | ~10 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run --reporter=verbose`
- **After every plan wave:** Run `npx vitest run`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** ~10 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 1-01-01 | 01 | 0 | FOUND-01 | smoke | `node -e "require('./package.json')"` | ❌ W0 | ⬜ pending |
| 1-01-02 | 01 | 0 | — | infra | `npx vitest run` (framework setup) | ❌ W0 | ⬜ pending |
| 1-02-01 | 02 | 1 | FOUND-02 | unit | `npx vitest run src/lib/db.test.ts` | ❌ W0 | ⬜ pending |
| 1-02-02 | 02 | 1 | FOUND-03 | unit | `npx vitest run src/models/index.test.ts` | ❌ W0 | ⬜ pending |
| 1-02-03 | 02 | 1 | FOUND-04 | unit | `npx vitest run src/models/index.test.ts` | ❌ W0 | ⬜ pending |
| 1-03-01 | 03 | 2 | FOUND-05 | unit | `npx vitest run src/lib/auth.test.ts` | ❌ W0 | ⬜ pending |
| 1-03-02 | 03 | 2 | FOUND-06 | smoke | `node -e "const fs=require('fs');const v=['MONGODB_URI','SEED_ACCOUNTS'];const c=fs.readFileSync('code/.env.example','utf8');v.forEach(k=>{if(!c.includes(k))throw new Error('Missing: '+k);})"` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `vitest.config.ts` — Vitest configuration with `@vitejs/plugin-react` and `@/` → `src/` alias
- [ ] `src/lib/db.test.ts` — Tests `connectDB()` singleton behavior (uses `mongodb-memory-server`)
- [ ] `src/models/index.test.ts` — Tests all 5 models import correctly and schema indexes are declared
- [ ] `src/lib/auth.test.ts` — Tests `withAuth`: 401 with no token, 401 with invalid token, passes user on valid token
- [ ] Install dev deps: `@vitejs/plugin-react`, `mongodb-memory-server`

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| `npm run dev` loads in browser | FOUND-01 | Requires browser + running dev server | Run `npm run dev`, open `http://localhost:3000`, confirm page loads without errors |
| MongoDB Atlas writes/reads | FOUND-02 | Requires live Atlas connection + real URI | Run seed script, verify account documents appear in Atlas dashboard |
| Seed script prints tokens | FOUND-05 | Output inspection only | Run `npm run seed`, confirm each team member's token is printed to stdout |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
