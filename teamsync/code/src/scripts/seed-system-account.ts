import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });
import mongoose from "mongoose";
import { connectDB } from "../lib/db";
import { ensureSystemAccount, SYSTEM_ACCOUNT_ID } from "../lib/system-account";

/**
 * Seeds the reserved system Account that backs the AuditLog SYSTEM_ACTOR_ID
 * sentinel (see ../lib/system-account.ts). Idempotent — re-running is a no-op.
 *
 * The same seed also runs automatically on server startup (bootstrap-runner),
 * so this script is mainly for local/manual use and one-off backfills. Run with
 * `pnpm seed:system` from `code/`.
 */
async function seedSystemAccount() {
  console.log("Connecting to MongoDB...");
  await connectDB();
  console.log("Connected.\n");

  const { created } = await ensureSystemAccount();
  console.log(
    created
      ? `Reserved system Account created (_id=${SYSTEM_ACCOUNT_ID}).`
      : `Reserved system Account already present (_id=${SYSTEM_ACCOUNT_ID}) — no-op.`,
  );

  await mongoose.disconnect();
  console.log("Done.");
}

seedSystemAccount().catch((err) => {
  console.error("seed-system-account failed:", err);
  process.exit(1);
});
