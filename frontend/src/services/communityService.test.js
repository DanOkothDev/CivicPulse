import { beforeEach, describe, expect, it, vi } from 'vitest';
import { communityService } from './communityService';

describe('communityService', () => {
  beforeEach(() => {
    localStorage.setItem('civicpulse_token', 'session-token');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ items: [], page: 2, per_page: 10, total: 0 }),
    }));
  });

  it('uses the shared authenticated API client and backend pagination contract', async () => {
    const result = await communityService.listGroupPublications(8, { page: 2, per_page: 10 });
    expect(result).toEqual({ items: [], page: 2, per_page: 10, total: 0 });
    expect(fetch).toHaveBeenCalledWith('/api/v1/community/groups/8/publications?page=2&per_page=10', expect.objectContaining({
      headers: expect.any(Headers),
    }));
    expect(fetch.mock.calls[0][1].headers.get('Authorization')).toBe('Bearer session-token');
  });

  it('serializes only the accepted group/publication/comment request fields', async () => {
    await communityService.createGroup({ name: 'Road safety', description: 'Local group' });
    expect(fetch.mock.calls[0][0]).toBe('/api/v1/community/groups');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ name: 'Road safety', description: 'Local group' });

    await communityService.createGroupPublication(8, {
      content_type: 'claim', title: 'Unsafe crossing', body: 'Details', category_id: 2,
    });
    expect(fetch.mock.calls[1][0]).toBe('/api/v1/community/groups/8/publications');
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
      content_type: 'claim', title: 'Unsafe crossing', body: 'Details', category_id: 2,
    });

    await communityService.createComment(12, { body: 'Useful information' });
    expect(fetch.mock.calls[2][0]).toBe('/api/v1/community/publications/12/comments');
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ body: 'Useful information' });
  });

  it('uses the implemented deletion paths', async () => {
    await communityService.leaveGroup(8);
    await communityService.deletePublication(12);
    await communityService.deleteComment(19);
    expect(fetch.mock.calls.map(([url, options]) => [url, options.method])).toEqual([
      ['/api/v1/community/groups/8/membership', 'DELETE'],
      ['/api/v1/community/publications/12', 'DELETE'],
      ['/api/v1/community/comments/19', 'DELETE'],
    ]);
  });
});
