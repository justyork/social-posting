import { describe, expect, it } from 'vitest';

import { deriveContentItemStatus } from '@/lib/domain/aggregate-status';

describe('deriveContentItemStatus', () => {
  it('returns published when all deliveries published', () => {
    expect(
      deriveContentItemStatus([
        { status: 'published', external_post_id: '1' },
        { status: 'published', external_post_id: '2' },
      ]),
    ).toBe('published');
  });

  it('returns partial when mix of published and failed', () => {
    expect(
      deriveContentItemStatus([
        { status: 'published', external_post_id: '1' },
        { status: 'failed', external_post_id: null },
      ]),
    ).toBe('partial');
  });

  it('returns publishing when any delivery is publishing', () => {
    expect(
      deriveContentItemStatus([
        { status: 'publishing', external_post_id: null },
        { status: 'pending', external_post_id: null },
      ]),
    ).toBe('publishing');
  });

  it('returns scheduled for pending deliveries on scheduled item', () => {
    expect(
      deriveContentItemStatus(
        [{ status: 'pending', external_post_id: null }],
        'scheduled',
      ),
    ).toBe('scheduled');
  });

  it('returns scheduled when item is scheduled with no deliveries', () => {
    expect(deriveContentItemStatus([], 'scheduled')).toBe('scheduled');
  });

  it('returns cancelled when item cancelled', () => {
    expect(
      deriveContentItemStatus([{ status: 'pending', external_post_id: null }], 'cancelled'),
    ).toBe('cancelled');
  });
});
