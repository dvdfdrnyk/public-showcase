import { describe, it, expect } from 'vitest';
import SystemConfig from './SystemConfig';

describe('SystemConfig model (Plan 15-01 T01-3/T01-4)', () => {
  it('schema requires key', () => {
    const instance = new SystemConfig({});
    const err = instance.validateSync();
    expect(err).toBeDefined();
    expect(err?.errors?.key).toBeDefined();
  });

  it("accepts v1's {key: 'bootstrapped', value: true, createdAt} doc shape", () => {
    const instance = new SystemConfig({
      key: 'bootstrapped',
      value: true,
      createdAt: new Date(),
    });
    const err = instance.validateSync();
    expect(err).toBeUndefined();
  });

  it("accepts Phase 15's {key: 'bootstrap', bootstrap_failed: {...}} doc shape", () => {
    const instance = new SystemConfig({
      key: 'bootstrap',
      bootstrap_failed: {
        at: new Date(),
        error_message: 'test error',
      },
    });
    const err = instance.validateSync();
    expect(err).toBeUndefined();
  });

  it("collection name is 'system_config'", () => {
    expect(SystemConfig.collection.collectionName).toBe('system_config');
  });

  it('schema is permissive (strict: false) — extra fields validate', () => {
    const instance = new SystemConfig({ key: 'test', extra_unknown_field: 'allowed' });
    const err = instance.validateSync();
    expect(err).toBeUndefined();
  });
});
