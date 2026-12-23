import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { connectDB } from './db';

/**
 * Runs first-boot host account creation if needed.
 *
 * On first boot (empty system_config, HOST_EMAIL + SEED_PASSWORD set):
 *   - Replicates migrate-auth.ts logic: sets host account active, sets other accounts pending,
 *     creates revoked_tokens TTL index, writes bootstrapped flag to system_config.
 *
 * On subsequent boots (bootstrapped flag found):
 *   - Skips immediately.
 *
 * When HOST_EMAIL/SEED_PASSWORD are absent (team member environment):
 *   - Skips silently.
 *
 * CRITICAL: Never calls process.exit() — errors are thrown to the caller (server.ts).
 */
export async function runBootstrapIfNeeded(): Promise<void> {
  try {
    await connectDB();

    const db = mongoose.connection.db!;
    const systemConfig = db.collection('system_config');

    // Check if bootstrap has already run
    const bootstrapped = await systemConfig.findOne({ key: 'bootstrapped' });
    if (bootstrapped !== null) {
      console.log('> Bootstrap already complete — skipping');
      return;
    }

    // Check for required env vars — absent means team member or already bootstrapped externally
    const hostEmail = process.env.HOST_EMAIL;
    const seedPassword = process.env.SEED_PASSWORD;

    if (!hostEmail || !seedPassword) {
      // The log names no sign-in setting (David's rule: no v1 email/password wording).
      console.log('> First-boot bootstrap not configured — skipping (the team signs in with GitHub)');
      return;
    }

    console.log('> Running first-boot bootstrap...');

    const accounts = db.collection('accounts');

    // 1. Drop token_1 index (unique index on null would conflict — ignore if already dropped)
    try {
      await accounts.dropIndex('token_1');
      console.log('> Dropped token_1 index');
    } catch {
      console.log('> token_1 index not found (already dropped or never created)');
    }

    // 2. Hash the seed password
    const passwordHash = await bcrypt.hash(seedPassword, 12);

    // 3. Set host account: active + host role + hashed seed password
    const hostResult = await accounts.updateOne(
      { email: hostEmail },
      {
        $set: { status: 'active', role: 'host', password_hash: passwordHash },
        $unset: { token: '' },
      },
    );
    console.log(`> Host account updated: ${hostResult.modifiedCount} modified`);

    // 4. Set all other accounts to pending (must re-register to set password)
    const othersResult = await accounts.updateMany(
      { email: { $ne: hostEmail } },
      {
        $set: { status: 'pending', role: 'member', password_hash: null },
        $unset: { token: '' },
      },
    );
    console.log(`> Other accounts set to pending: ${othersResult.modifiedCount} modified`);

    // 5. Create revoked_tokens collection if not exists
    const colls = await db.listCollections({ name: 'revoked_tokens' }).toArray();
    if (colls.length === 0) {
      await db.createCollection('revoked_tokens');
      console.log('> Created revoked_tokens collection');
    }

    // 6. Ensure TTL index on revoked_tokens.expires_at
    await db
      .collection('revoked_tokens')
      .createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 });
    console.log('> TTL index on revoked_tokens.expires_at ensured');

    // 7. Write bootstrapped flag so subsequent boots skip this entirely
    await systemConfig.insertOne({ key: 'bootstrapped', value: true, createdAt: new Date() });

    console.log('> Bootstrap complete');
  } catch (err) {
    console.error('Bootstrap failed:', err);
    throw err;
  }
}
