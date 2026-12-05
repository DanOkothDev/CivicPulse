import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../context/ToastContext';
import { communityService } from '../../../services/communityService';
import CommunityPublicationPage from './CommunityPublicationPage';

vi.mock('../../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../../context/ToastContext', () => ({ useToast: vi.fn() }));
vi.mock('../../../services/communityService', () => ({
  communityService: {
    getPublication: vi.fn(), getGroup: vi.fn(), deletePublication: vi.fn(),
    listComments: vi.fn(), createComment: vi.fn(), deleteComment: vi.fn(),
  },
}));

const publication = { id: 22, county_id: 2, group_id: 7, content_type: 'claim', title: 'Damaged bridge', body: 'Residents saw a damaged bridge.', category: { id: 3, name: 'Roads' }, author_id: 4, author_name: 'Ari', created_at: '2026-11-27T10:00:00+00:00', updated_at: '2026-11-27T10:00:00+00:00' };
const comments = [
  { id: 50, publication_id: 22, parent_comment_id: null, author_id: 4, author_name: 'Ari', body: 'I saw it too.', created_at: '2026-11-27T10:01:00+00:00', updated_at: '2026-11-27T10:01:00+00:00' },
  { id: 51, publication_id: 22, parent_comment_id: null, author_id: 8, author_name: 'Nia', body: 'Thanks for sharing.', created_at: '2026-11-27T10:02:00+00:00', updated_at: '2026-11-27T10:02:00+00:00' },
];

function renderPublication() {
  return render(
    <MemoryRouter initialEntries={['/communities/publications/22']}>
      <Routes>
        <Route path="/communities/publications/:publicationId" element={<CommunityPublicationPage />} />
        <Route path="/communities/:groupId" element={<p>Group page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('CommunityPublicationPage', () => {
  const toast = { success: vi.fn(), error: vi.fn() };
  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({ user: { id: 4, role: 'resident' } });
    useToast.mockReturnValue(toast);
    communityService.getPublication.mockResolvedValue(publication);
    communityService.getGroup.mockResolvedValue({ id: 7, is_member: true });
    communityService.listComments.mockResolvedValue({ items: comments, page: 1, per_page: 20, total: 2 });
    communityService.createComment.mockResolvedValue({ ...comments[0], id: 52 });
    communityService.deleteComment.mockResolvedValue(null);
    communityService.deletePublication.mockResolvedValue(null);
  });

  it('renders the actual publication fields, claim notice and discussion', async () => {
    renderPublication();
    expect(await screen.findByRole('heading', { name: 'Damaged bridge' })).toBeTruthy();
    expect(screen.getByText(/Shared by/)).toBeTruthy();
    expect(screen.getByText(/not been verified/)).toBeTruthy();
    expect(await screen.findByText('I saw it too.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete publication' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete comment by Ari' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete comment by Nia' })).toBeNull();
  });

  it('creates comments and allows deletion only for the author', async () => {
    const user = userEvent.setup();
    renderPublication();
    await screen.findByText('I saw it too.');
    await user.type(screen.getByRole('textbox', { name: 'Write a comment' }), 'Helpful detail');
    await user.click(screen.getByRole('button', { name: 'Comment' }));
    await waitFor(() => expect(communityService.createComment).toHaveBeenCalledWith(22, { body: 'Helpful detail' }));

    await user.click(screen.getByRole('button', { name: 'Delete comment by Ari' }));
    await waitFor(() => expect(communityService.deleteComment).toHaveBeenCalledWith(50));
  });

  it('deletes the author publication and reports API errors', async () => {
    const user = userEvent.setup();
    renderPublication();
    await screen.findByRole('heading', { name: 'Damaged bridge' });
    await user.click(screen.getByRole('button', { name: 'Delete publication' }));
    await waitFor(() => expect(communityService.deletePublication).toHaveBeenCalledWith(22));

    communityService.getPublication.mockRejectedValueOnce({ status: 404, message: 'Not found' });
    const { unmount } = renderPublication();
    expect(await screen.findByRole('heading', { name: 'Publication unavailable' })).toBeTruthy();
    expect(screen.getByText(/may have been removed/)).toBeTruthy();
    unmount();
  });

  it('does not show author delete controls to another resident', async () => {
    useAuth.mockReturnValue({ user: { id: 77, role: 'resident' } });
    renderPublication();
    await screen.findByRole('heading', { name: 'Damaged bridge' });
    expect(screen.queryByRole('button', { name: 'Delete publication' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete comment by Ari' })).toBeNull();
  });
});
