/**
 * Secret account fields are enforced at the data layer: `select: false` on the
 * schema, a toJSON transform, and an aggregation hook (models/Account.ts). No
 * ordinary query of any shape returns them; only an explicit `+field` select
 * does, and only lib/github-tokens.ts uses one. Machine-credential verifier
 * hashes follow the same rule (models/MachineCredential.ts).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let mongod: MongoMemoryServer;
let Account: typeof import('@/models/Account').default;
let ACCOUNT_SECRET_FIELDS: readonly string[];
let accountId: mongoose.Types.ObjectId;

const SECRETS = {
  password_hash: 'schema-test-password-hash',
  github_oauth_token_enc: 'schema-test-access-token-ciphertext',
  github_oauth_refresh_token_enc: 'schema-test-refresh-token-ciphertext',
  token: 'schema-test-legacy-session-token',
};

function expectNoSecrets(value: unknown): void {
  const text = JSON.stringify(value);
  for (const field of ACCOUNT_SECRET_FIELDS) expect(text).not.toContain(`"${field}"`);
  for (const secret of Object.values(SECRETS)) expect(text).not.toContain(secret);
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  const mod = await import('@/models/Account');
  Account = mod.default;
  ACCOUNT_SECRET_FIELDS = mod.ACCOUNT_SECRET_FIELDS;
  const created = await Account.create({
    name: 'Schema Secret',
    email: 'schema-secret@example.com',
    status: 'active',
    role: 'member',
  });
  accountId = created._id as mongoose.Types.ObjectId;
  // Straight to the collection, as an old document or a migration would leave it.
  await mongoose.connection.db!.collection('accounts').updateOne({ _id: accountId }, { $set: SECRETS });
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

describe('Account secret fields are never loaded by default', () => {
  it('the schema lists every secret field as select:false', () => {
    for (const field of ACCOUNT_SECRET_FIELDS) {
      expect(Account.schema.path(field), field).toBeDefined();
      expect((Account.schema.path(field) as unknown as { options: { select?: boolean } }).options.select, field).toBe(false);
    }
  });

  it('a default Account.find() leaves them out, hydrated and lean', async () => {
    const hydrated = await Account.find({});
    expect(hydrated).toHaveLength(1);
    for (const field of ACCOUNT_SECRET_FIELDS) expect(hydrated[0].get(field)).toBeUndefined();
    expectNoSecrets(hydrated.map((d) => d.toObject()));
    expectNoSecrets(await Account.find({}).lean());
  });

  it('findById, findOne and an exclusion projection leave them out', async () => {
    expectNoSecrets(await Account.findById(accountId).lean());
    expectNoSecrets(await Account.findOne({ email: 'schema-secret@example.com' }).lean());
    expectNoSecrets(await Account.findById(accountId, { unread_count: 0 }).lean());
  });

  it('findOneAndUpdate and findByIdAndUpdate return the updated document without them', async () => {
    expectNoSecrets(
      await Account.findOneAndUpdate({ _id: accountId }, { $set: { tag_color: '#111111' } }, { returnDocument: 'after' }).lean(),
    );
    expectNoSecrets(
      await Account.findByIdAndUpdate(accountId, { $set: { tag_color: '#222222' } }, { returnDocument: 'after' }).lean(),
    );
  });

  it('populate() through another model leaves them out', async () => {
    const Project = (await import('@/models/Project')).default;
    const project = await Project.create({
      title: 'Populated',
      created_by: accountId,
      contributors: [accountId],
      active_workers: [accountId],
    });
    const populated = await Project.findById(project._id).populate('contributors').populate('active_workers').lean();
    expect(JSON.stringify(populated)).toContain('Schema Secret');
    expectNoSecrets(populated);
    await Project.deleteOne({ _id: project._id });
  });

  it('an aggregation on accounts drops them, even one that asks for every field', async () => {
    const rows = await Account.aggregate([{ $match: { _id: accountId } }, { $project: { password_hash: 1, github_oauth_token_enc: 1, name: 1 } }]);
    expect(rows).toHaveLength(1);
    expectNoSecrets(rows);
    expectNoSecrets(await Account.aggregate([{ $match: {} }]));
  });

  it('a document that holds secrets in memory never serializes them', async () => {
    const doc = await Account.findById(accountId).select('+github_oauth_token_enc +password_hash');
    expect(doc!.get('github_oauth_token_enc')).toBe(SECRETS.github_oauth_token_enc);
    expectNoSecrets(JSON.parse(JSON.stringify(doc)));
    const fresh = await Account.create({
      name: 'Fresh',
      email: 'fresh-secret@example.com',
      status: 'active',
      github_oauth_token_enc: 'schema-test-access-token-ciphertext',
    });
    expectNoSecrets(JSON.parse(JSON.stringify(fresh)));
    await Account.deleteOne({ _id: fresh._id });
  });

  it('an explicit +field select is the only way to read them', async () => {
    const doc = await Account.findById(accountId)
      .select('+github_oauth_token_enc +github_oauth_refresh_token_enc')
      .lean<Record<string, unknown>>();
    expect(doc!.github_oauth_token_enc).toBe(SECRETS.github_oauth_token_enc);
    expect(doc!.github_oauth_refresh_token_enc).toBe(SECRETS.github_oauth_refresh_token_enc);
    expect(doc!.password_hash).toBeUndefined();
  });

  it('saving a document loaded without them keeps the stored values', async () => {
    const doc = await Account.findById(accountId);
    doc!.set('name', 'Schema Secret Renamed');
    await doc!.save();
    const raw = await mongoose.connection.db!.collection('accounts').findOne({ _id: accountId });
    expect(raw!.github_oauth_token_enc).toBe(SECRETS.github_oauth_token_enc);
    expect(raw!.password_hash).toBe(SECRETS.password_hash);
    await Account.updateOne({ _id: accountId }, { $set: { name: 'Schema Secret' } });
  });
});

describe('lib/github-tokens.ts is the explicit loader', () => {
  it('loads only the token pair, and reports whether one is stored', async () => {
    const { loadGitHubTokens, hasGitHubToken } = await import('@/lib/github-tokens');
    const tokens = await loadGitHubTokens({ _id: accountId });
    expect(tokens).toEqual({
      access_token_enc: SECRETS.github_oauth_token_enc,
      refresh_token_enc: SECRETS.github_oauth_refresh_token_enc,
    });
    expect(await hasGitHubToken({ _id: accountId })).toBe(true);

    const other = await Account.create({ name: 'No GitHub', email: 'no-github@example.com', status: 'active' });
    expect(await loadGitHubTokens({ _id: other._id })).toBeNull();
    expect(await hasGitHubToken({ _id: other._id })).toBe(false);
    expect(await hasGitHubToken(null)).toBe(false);
    await Account.deleteOne({ _id: other._id });
  });

  it('stores a rotated pair, and the same account object sees it at once', async () => {
    const { loadGitHubTokens, storeGitHubTokens } = await import('@/lib/github-tokens');
    const account = { _id: accountId };
    await loadGitHubTokens(account);
    await storeGitHubTokens(account, { access_token_enc: 'rotated-access', refresh_token_enc: 'rotated-refresh' });
    expect(await loadGitHubTokens(account)).toEqual({ access_token_enc: 'rotated-access', refresh_token_enc: 'rotated-refresh' });
    const raw = await mongoose.connection.db!.collection('accounts').findOne({ _id: accountId });
    expect(raw!.github_oauth_token_enc).toBe('rotated-access');
    await mongoose.connection.db!.collection('accounts').updateOne({ _id: accountId }, { $set: SECRETS });
  });
});

describe('only the three credential paths ask for a secret field', () => {
  it('no other source file selects one by name or reads the accounts collection directly', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const srcRoot = path.resolve(__dirname, '..');
    const files = (fs.readdirSync(srcRoot, { recursive: true }) as string[])
      .map((f) => f.split(path.sep).join('/'))
      .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.startsWith('test-utils/'));
    const secretSelect =
      /\+(password_hash|github_oauth_token_enc|github_oauth_refresh_token_enc|token|verifier_hash)\b|\b(password_hash|github_oauth_token_enc|github_oauth_refresh_token_enc|verifier_hash)\s*:\s*(1|true)\b/;
    const allowedSelect = new Set(['lib/github-tokens.ts', 'lib/machine-auth.ts', 'lib/machine-token-exchange.ts']);
    // Raw collection access skips the schema; only these write-only paths use it.
    // lib/demo-admin.ts renames a demo copy's (fictional) visitor, in that copy's
    // database on the demo cluster, never the live one.
    const rawAccounts = /collection\(\s*['"]accounts['"]\s*\)/;
    const allowedRaw = new Set(['lib/bootstrap.ts', 'scripts/migrate-auth.ts', 'lib/demo-admin.ts']);
    const offenders: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(path.join(srcRoot, file), 'utf8');
      if (secretSelect.test(text) && !allowedSelect.has(file)) offenders.push(`${file}: selects a secret field`);
      if (rawAccounts.test(text) && !allowedRaw.has(file)) offenders.push(`${file}: reads the accounts collection directly`);
    }
    expect(offenders).toEqual([]);
    expect(files.length).toBeGreaterThan(300);
  });
});

describe('MachineCredential verifier hashes are never loaded by default', () => {
  it('a default find leaves verifier_hash out; +verifier_hash reads it', async () => {
    const MachineCredential = (await import('@/models/MachineCredential')).default;
    const { mintSecret, hashVerifier } = await import('@/lib/machine-auth');
    const { selector, verifier } = mintSecret();
    const hash = hashVerifier(verifier);
    await MachineCredential.create({
      selector,
      verifier_hash: hash,
      owner_account_id: accountId,
      kind: 'delegated',
      token_type: 'access',
      expires_at: new Date(Date.now() + 60_000),
      created_by: 'schema-test',
    });
    const plain = await MachineCredential.findOne({ selector }).lean<Record<string, unknown>>();
    expect(plain!.verifier_hash).toBeUndefined();
    expect(JSON.stringify(await MachineCredential.find({}).lean())).not.toContain('verifier_hash');
    const withHash = await MachineCredential.findOne({ selector }).select('+verifier_hash').lean<Record<string, unknown>>();
    expect(withHash!.verifier_hash).toBeDefined();
  });
});
