import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../context/ToastContext';
import { api } from '../../../services/api';
import { communityService } from '../../../services/communityService';
import CommunityGroupPage from './CommunityGroupPage';

vi.mock('../../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../../context/ToastContext', () => ({ useToast: vi.fn() }));
vi.mock('../../../services/api', () => ({ api: { reference: { getCategories: vi.fn() } } }));
vi.mock('../../../services/communityService', () => ({
  communityService: {
    getGroup: vi.fn(), joinGroup: vi.fn(), leaveGroup: vi.fn(),
    listGroupPublications: vi.fn(), createGroupPublication: vi.fn(),
  },
}));

const group = { id: 7, name: 'Road safety group', description: 'Safer streets together.', county_id: 2, creator_id: 99, is_member: true, member_count: 8, created_at: '2026-11-27T10:00:00+00:00' };
const post = { id: 44, county_id: 2, group_id: 7, content_type: 'post', title: 'Crosswalk', body: 'Please use care.', author_id: 4, author_name: 'Ari', created_at: '2026-11-27T10:00:00+00:00', updated_at: '2026-11-27T10:00:00+00:00', category: null };
const pageResult = { items: [post], page: 1, per_page: 10, total: 1 };

function renderGroup() {
  return render(
    <MemoryRouter initialEntries={['/communities/7']}>
      <Routes><Route path="/communities/:groupId" element={<CommunityGroupPage />} /></Routes>
    </MemoryRouter>,
  );
}

describe('CommunityGroupPage', () => {
  const toast = { success: vi.fn(), error: vi.fn() };
  beforeEach(() => {
    vi.clearAllMocks();
    useAuth.mockReturnValue({ user: { id: 4, name: 'Ari', role: 'resident' } });
    useToast.mockReturnValue(toast);
    communityService.getGroup.mockResolvedValue(group);
    communityService.listGroupPublications.mockResolvedValue(pageResult);
    communityService.joinGroup.mockResolvedValue({ ...group, is_member: true });
    communityService.leaveGroup.mockResolvedValue(null);
    communityService.createGroupPublication.mockResolvedValue(post);
    api.reference.getCategories.mockResolvedValue([{ id: 3, name: 'Roads', icon: 'road' }]);
  });

  it('loads group details and member-only publications', async () => {
    renderGroup();
    expect(await screen.findByRole('heading', { name: 'Road safety group' })).toBeTruthy();
    expect(await screen.findByText('Crosswalk')).toBeTruthy();
    expect(communityService.listGroupPublications).toHaveBeenCalledWith('7', { page: 1, per_page: 10 });
  });

  it('shows a join prompt without requesting private publications for nonmembers', async () => {
    communityService.getGroup.mockResolvedValue({ ...group, is_member: false });
    renderGroup();
    expect(await screen.findByText('Join to see the group discussion')).toBeTruthy();
    expect(communityService.listGroupPublications).not.toHaveBeenCalled();
    await userEvent.setup().click(screen.getAllByRole('button', { name: 'Join group' }).at(-1));
    await waitFor(() => expect(communityService.joinGroup).toHaveBeenCalledWith(7));
    expect(await screen.findByText('Crosswalk')).toBeTruthy();
  });

  it('allows membership changes and preserves group creator controls', async () => {
    const user = userEvent.setup();
    renderGroup();
    await screen.findByRole('heading', { name: 'Road safety group' });
    await user.click(screen.getByRole('button', { name: 'Leave group' }));
    await waitFor(() => expect(communityService.leaveGroup).toHaveBeenCalledWith(7));
    expect(screen.getByText('Join to see the group discussion')).toBeTruthy();

    useAuth.mockReturnValue({ user: { id: 99, role: 'resident' } });
    communityService.getGroup.mockResolvedValue(group);
    const { unmount } = renderGroup();
    await screen.findByText('Group creator');
    expect(screen.queryByRole('button', { name: 'Leave group' })).toBeNull();
    unmount();
  });

  it('creates a claim using the backend publication fields', async () => {
    const user = userEvent.setup();
    renderGroup();
    await screen.findByRole('heading', { name: 'Road safety group' });
    await user.selectOptions(screen.getByLabelText('Publication type'), 'claim');
    await user.type(screen.getByLabelText(/Title/), 'Unsafe crossing');
    await user.selectOptions(await screen.findByLabelText('Category'), '3');
    await user.type(screen.getByLabelText(/What would you like to share/), 'Residents observed a damaged crossing.');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish' }).disabled).toBe(false));
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(communityService.createGroupPublication).toHaveBeenCalledWith('7', {
      content_type: 'claim', title: 'Unsafe crossing', body: 'Residents observed a damaged crossing.', category_id: 3,
    }));
    expect(toast.success).toHaveBeenCalled();
  });

  it('shows an error and retry when group details are inaccessible', async () => {
    communityService.getGroup.mockRejectedValueOnce({ status: 404, message: 'Not found' });
    renderGroup();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to groups' })).toBeTruthy();
  });
});
