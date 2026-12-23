import { describe, it, expect } from 'vitest';
import { readProjectInput } from './project-input';
import { MAX_TAG_LABEL_CHARS } from './upload-constants';

describe('readProjectInput: tags on create have the same length bound as adding a tag later', () => {
  it(`accepts a ${MAX_TAG_LABEL_CHARS}-character label and refuses a longer one`, () => {
    const label = 'x'.repeat(MAX_TAG_LABEL_CHARS);
    expect(readProjectInput({ title: 'T', tags: [{ slug: label, label }] }, 'create').ok).toBe(true);
    const long = 'x'.repeat(MAX_TAG_LABEL_CHARS + 1);
    expect(readProjectInput({ title: 'T', tags: [{ slug: 'ok', label: long }] }, 'create').ok).toBe(false);
  });
});
