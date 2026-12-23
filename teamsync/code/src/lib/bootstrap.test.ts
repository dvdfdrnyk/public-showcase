import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock dependencies before importing the module under test
vi.mock('./db', () => ({
  connectDB: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('mongoose', () => ({
  default: {
    connection: {
      db: {
        collection: vi.fn(),
      },
    },
  },
}));

vi.mock('bcryptjs', () => ({
  default: {
    hash: vi.fn().mockResolvedValue('hashed_password'),
  },
}));

describe('runBootstrapIfNeeded', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetAllMocks();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('skips bootstrap when system_config already has bootstrapped flag', async () => {
    // Arrange: system_config collection returns a bootstrapped document
    const mockInsertOne = vi.fn();
    const mockFindOne = vi.fn().mockResolvedValue({ key: 'bootstrapped', value: true });
    const mockCollection = vi.fn().mockReturnValue({ findOne: mockFindOne, insertOne: mockInsertOne });
    const mongoose = await import('mongoose');
    (mongoose.default.connection.db as any).collection = mockCollection;

    // Act
    const { runBootstrapIfNeeded } = await import('./bootstrap');
    await runBootstrapIfNeeded();

    // Assert: findOne was called to check flag; no further DB writes occurred
    expect(mockFindOne).toHaveBeenCalledWith({ key: 'bootstrapped' });
    // insertOne should NOT have been called (bootstrap was skipped)
    expect(mockInsertOne).not.toHaveBeenCalled();
  });

  it('skips bootstrap gracefully when HOST_EMAIL is absent', async () => {
    // Arrange: no bootstrapped flag in DB, but HOST_EMAIL not set
    const mockFindOne = vi.fn().mockResolvedValue(null); // no flag found
    const mockCollection = vi.fn().mockReturnValue({ findOne: mockFindOne });
    const mongoose = await import('mongoose');
    (mongoose.default.connection.db as any).collection = mockCollection;

    delete process.env.HOST_EMAIL;
    delete process.env.SEED_PASSWORD;

    // Act
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { runBootstrapIfNeeded } = await import('./bootstrap');
    await runBootstrapIfNeeded();

    // Assert: function returns without error; no account updates attempted
    expect(mockFindOne).toHaveBeenCalled();
    // The log line names no password setting (F3).
    const lines = log.mock.calls.map((c) => String(c[0]));
    log.mockRestore();
    expect(lines.some((l) => l.includes('skipping'))).toBe(true);
    expect(lines.join('\n')).not.toMatch(/PASSWORD/i);
  });

  it('runs migrate logic and writes bootstrapped flag when flag absent and HOST_EMAIL set', async () => {
    // Arrange: no bootstrapped flag, HOST_EMAIL and SEED_PASSWORD present
    const mockInsertOne = vi.fn().mockResolvedValue({ insertedId: 'id' });
    const mockFindOne = vi.fn().mockResolvedValue(null);
    const mockUpdateOne = vi.fn().mockResolvedValue({ modifiedCount: 1 });
    const mockUpdateMany = vi.fn().mockResolvedValue({ modifiedCount: 0 });
    const mockListCollections = vi.fn().mockReturnValue({ toArray: vi.fn().mockResolvedValue([]) });
    const mockCreateIndex = vi.fn().mockResolvedValue('index_name');

    const mockCollection = vi.fn().mockImplementation((name: string) => {
      if (name === 'system_config') return { findOne: mockFindOne, insertOne: mockInsertOne };
      if (name === 'accounts') return { dropIndex: vi.fn(), updateOne: mockUpdateOne, updateMany: mockUpdateMany };
      if (name === 'revoked_tokens') return { createIndex: mockCreateIndex };
      return {};
    });

    const mockCreateCollection = vi.fn().mockResolvedValue(undefined);

    const mongoose = await import('mongoose');
    (mongoose.default.connection.db as any).collection = mockCollection;
    (mongoose.default.connection.db as any).listCollections = mockListCollections;
    (mongoose.default.connection.db as any).createCollection = mockCreateCollection;

    process.env.HOST_EMAIL = 'host@example.com';
    process.env.SEED_PASSWORD = 'testpassword123';

    // Act
    const { runBootstrapIfNeeded } = await import('./bootstrap');
    await runBootstrapIfNeeded();

    // Assert: bootstrapped flag was written to system_config
    expect(mockInsertOne).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'bootstrapped', value: true })
    );
    // Assert: host account was updated
    expect(mockUpdateOne).toHaveBeenCalledWith(
      { email: 'host@example.com' },
      expect.objectContaining({ $set: expect.objectContaining({ status: 'active', role: 'host' }) })
    );
  });
});
