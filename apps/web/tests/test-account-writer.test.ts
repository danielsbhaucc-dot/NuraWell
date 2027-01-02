import { describe, it, expect } from 'vitest';
import { testAccountWriterOverride, TEST_ACCOUNT_WRITER_SLUG } from '../lib/ai/test-account-writer';

describe('test account writer override', () => {
  it('forces the cheap lane for role=test', () => {
    const override = testAccountWriterOverride('test');
    expect(override?.slug).toBe(TEST_ACCOUNT_WRITER_SLUG);
    expect(override?.writer).toBe('llama4');
  });
  it('admins keep the real router, so the owner sees what users see', () => {
    expect(testAccountWriterOverride('admin')).toBeNull();
    expect(testAccountWriterOverride('admin', 'owner@example.com')).toBeNull();
  });
  it('forces the cheap lane for @test.com emails even with role=user', () => {
    expect(testAccountWriterOverride('user', 'qa1@test.com')?.slug).toBe(TEST_ACCOUNT_WRITER_SLUG);
    expect(testAccountWriterOverride(null, ' QA@TEST.COM ')?.slug).toBe(TEST_ACCOUNT_WRITER_SLUG);
  });
  it('never touches real users', () => {
    expect(testAccountWriterOverride('user')).toBeNull();
    expect(testAccountWriterOverride('user', 'someone@gmail.com')).toBeNull();
    expect(testAccountWriterOverride('user', 'a@test.com.evil.io')).toBeNull();
    expect(testAccountWriterOverride(null)).toBeNull();
  });
});
