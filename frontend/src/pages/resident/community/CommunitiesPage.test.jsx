import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useToast } from '../../../context/ToastContext';
import { communityService } from '../../../services/communityService';
import CommunitiesPage from './CommunitiesPage';

vi.mock('../../../context/ToastContext', () => ({ useToast: vi.fn() }));
vi.mock('../../../services/communityService', () => ({
  communityService: {
    listGroups: vi.fn(), createGroup: vi.fn(), joinGroup: vi.fn(),
  },
}));

const groups = [
  { id: 4, name: 'Juja Residents', description: 'Local conversations', county_id: 47, creator_id: 9, is_member: false, member_count: 12, created_at: '2026-11-27T10:00:00+00:00' },
];

function renderPage() {
  return render(<MemoryRouter><CommunitiesPage /></MemoryRouter>);
}

describe('CommunitiesPage', () => {
  const toast = { success: vi.fn(), error: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    useToast.mockReturnValue(toast);
    communityService.listGroups.mockResolvedValue({ items: groups, page: 1, per_page: 12, total: 1 });
    communityService.createGroup.mockResolvedValue({ ...groups[0], id: 5, is_member: true });
    communityService.joinGroup.mockResolvedValue({ ...groups[0], is_member: true });
  });

  it('shows loading and then the county group with membership and count', async () => {
    let resolveGroups;
    communityService.listGroups.mockReturnValueOnce(new Promise((resolve) => { resolveGroups = resolve; }));
    renderPage();
    expect(screen.getByRole('status').textContent).toContain('Loading');
    resolveGroups({ items: groups, page: 1, per_page: 12, total: 1 });
    expect(await screen.findByRole('heading', { name: 'Juja Residents' })).toBeTruthy();
    expect(screen.getByText('12 members')).toBeTruthy();
    expect(screen.getByText('Join group')).toBeTruthy();
  });

  it('searches and paginates using the backend response shape', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('heading', { name: 'Juja Residents' });
    await user.type(screen.getByRole('textbox', { name: 'Search groups' }), 'Juja');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(communityService.listGroups).toHaveBeenLastCalledWith({ page: 1, per_page: 12, search: 'Juja' }));

    communityService.listGroups.mockResolvedValueOnce({ items: groups, page: 1, per_page: 12, total: 25 });
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('Page 1 of 3')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(communityService.listGroups).toHaveBeenLastCalledWith({ page: 2, per_page: 12, search: 'Juja' }));
  });

  it('creates a group without sending a county and joins a group', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('heading', { name: 'Juja Residents' });
    await user.click(screen.getByRole('button', { name: 'Create a group' }));
    await user.type(screen.getByLabelText('Group name'), 'Clean streets');
    await user.type(screen.getByLabelText('Description'), 'Neighbourhood clean-up plans');
    await user.click(screen.getByRole('button', { name: 'Create group' }));
    await waitFor(() => expect(communityService.createGroup).toHaveBeenCalledWith({
      name: 'Clean streets', description: 'Neighbourhood clean-up plans',
    }));
    expect(communityService.createGroup.mock.calls[0][0]).not.toHaveProperty('county_id');
    expect(toast.success).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Join group' }));
    await waitFor(() => expect(communityService.joinGroup).toHaveBeenCalledWith(4));
  });

  it('renders empty and profile-completion states', async () => {
    communityService.listGroups.mockResolvedValueOnce({ items: [], page: 1, per_page: 12, total: 0 });
    const { unmount } = render(<MemoryRouter><CommunitiesPage /></MemoryRouter>);
    expect(await screen.findByText('No groups yet')).toBeTruthy();
    unmount();
    communityService.listGroups.mockRejectedValueOnce({ message: 'Profile needs a county', code: 'county_profile_required' });
    renderPage();
    expect(await screen.findByRole('link', { name: 'Complete your profile' })).toBeTruthy();
  });

  it('shows an API error and retries', async () => {
    communityService.listGroups.mockRejectedValueOnce(new Error('Network unavailable'));
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/Could not load community groups/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Juja Residents' })).toBeTruthy();
  });
});
