import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { RANGE, TEXT } from '@/lib/limits';

/**
 * recordAudit keeps every field it is given (the Phase 17/18 fields used to be
 * dropped by strict mode) and cuts each text to its column's limit, so a row is
 * never lost to a validator.
 */

let mongod: MongoMemoryServer;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  const { connectDB } = await import('@/lib/db');
  await connectDB();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

async function lastRow(action: string): Promise<Record<string, unknown>> {
  const AuditLog = (await import('@/models/AuditLog')).default;
  const row = await AuditLog.findOne({ action }).sort({ timestamp: -1, _id: -1 }).lean<Record<string, unknown>>();
  expect(row).not.toBeNull();
  return row!;
}

describe('recordAudit: the inbox and module fields', () => {
  it('keeps inbox_issue_number, inbox_issue_url, context_file_path, module_id and module_scope', async () => {
    const { recordAudit } = await import('@/lib/audit');
    const accountId = new mongoose.Types.ObjectId();
    await recordAudit({
      account_id: accountId,
      action: 'context_file_attached',
      success: true,
      inbox_issue_number: 42,
      inbox_issue_url: 'https://github.com/o/r/issues/42',
      context_file_path: 'docs/spec.md',
    });
    await recordAudit({
      account_id: accountId,
      action: 'module_scope_granted',
      success: true,
      module_id: 'org.example.guides',
      module_scope: 'read.repos',
    });
    expect(await lastRow('context_file_attached')).toMatchObject({
      inbox_issue_number: 42,
      inbox_issue_url: 'https://github.com/o/r/issues/42',
      context_file_path: 'docs/spec.md',
    });
    expect(await lastRow('module_scope_granted')).toMatchObject({
      module_id: 'org.example.guides',
      module_scope: 'read.repos',
    });
  });
});

describe('recordAudit: every text is cut to its limit, and the row is written', () => {
  it('cuts paths, the commit message, error and third-party text, the repo, and the new fields', async () => {
    const { recordAudit } = await import('@/lib/audit');
    const long = (n: number) => 'x'.repeat(n + 50);
    await recordAudit({
      account_id: new mongoose.Types.ObjectId(),
      action: 'git_rename',
      success: false,
      repo: { owner: long(39), name: long(100) },
      target_path: long(TEXT.repoPath),
      from_path: long(TEXT.repoPath),
      branch: long(255),
      sha: long(TEXT.auditText),
      commit_message: long(TEXT.commitMessage),
      error_message: long(TEXT.auditText),
      expected: long(TEXT.auditText),
      actual: long(TEXT.auditText),
      yml_error_message: long(TEXT.auditText),
      bootstrap_failed_detail: { error_message: long(TEXT.auditText), at: new Date() },
      inbox_issue_url: long(TEXT.url),
      context_file_path: long(TEXT.contextPath),
      module_id: long(TEXT.moduleId),
      module_scope: long(TEXT.auditText),
    });
    const row = await lastRow('git_rename');
    const lengths = (o: Record<string, unknown>, keys: string[]) =>
      Object.fromEntries(keys.map((k) => [k, (o[k] as string).length]));
    expect(
      lengths(row, [
        'target_path',
        'from_path',
        'branch',
        'sha',
        'commit_message',
        'error_message',
        'expected',
        'actual',
        'yml_error_message',
        'inbox_issue_url',
        'context_file_path',
        'module_id',
        'module_scope',
      ]),
    ).toEqual({
      target_path: TEXT.repoPath,
      from_path: TEXT.repoPath,
      branch: 255,
      sha: TEXT.auditText,
      commit_message: TEXT.commitMessage,
      error_message: TEXT.auditText,
      expected: TEXT.auditText,
      actual: TEXT.auditText,
      yml_error_message: TEXT.auditText,
      inbox_issue_url: TEXT.url,
      context_file_path: TEXT.contextPath,
      module_id: TEXT.moduleId,
      module_scope: TEXT.auditText,
    });
    expect(lengths(row.repo as Record<string, unknown>, ['owner', 'name'])).toEqual({ owner: 39, name: 100 });
    expect(((row.bootstrap_failed_detail as Record<string, unknown>).error_message as string).length).toBe(TEXT.auditText);
  });

  it('keeps text at its limit as it is, and never splits a surrogate pair when cutting', async () => {
    const { boundAuditInput } = await import('@/lib/audit');
    const exact = 'y'.repeat(TEXT.commitMessage);
    expect(boundAuditInput({ account_id: 'x', action: 'git_commit', success: true, commit_message: exact }).commit_message).toBe(exact);
    // The limit falls between the two halves of an emoji: the emoji goes whole.
    const emoji = `${'z'.repeat(TEXT.commitMessage - 1)}😀`;
    const cut = boundAuditInput({ account_id: 'x', action: 'git_commit', success: true, commit_message: emoji }).commit_message!;
    expect(cut).toBe('z'.repeat(TEXT.commitMessage - 1));
  });

  it('leaves out an issue number that is not a whole number in range, and still writes the row', async () => {
    const { recordAudit } = await import('@/lib/audit');
    for (const bad of [0, -1, 1.5, RANGE.issueNumber.max + 1, Number.NaN]) {
      await recordAudit({ account_id: new mongoose.Types.ObjectId(), action: 'inbox_item_updated', success: true, inbox_issue_number: bad });
    }
    const AuditLog = (await import('@/models/AuditLog')).default;
    const rows = await AuditLog.find({ action: 'inbox_item_updated' }).lean<Array<Record<string, unknown>>>();
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => r.inbox_issue_number === undefined)).toBe(true);
  });

  it('a row with no long text is written unchanged and never throws', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { recordAudit } = await import('@/lib/audit');
    await expect(
      recordAudit({ account_id: new mongoose.Types.ObjectId(), action: 'repo_link', success: true, repo: { owner: 'o', name: 'r' } }),
    ).resolves.toBeUndefined();
    expect(log.mock.calls.some(([line]) => String(line).includes('dual_write_failed'))).toBe(false);
    log.mockRestore();
  });
});
