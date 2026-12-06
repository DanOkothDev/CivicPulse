import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DepartmentCommunitiesPage from './DepartmentCommunitiesPage';

const { api, communityService, auth } = vi.hoisted(() => ({
  api: { reference: { getCounties: vi.fn() } },
  communityService: {
    listCommunities: vi.fn(), listPrivateFeedback: vi.fn(), listCommunityAudit: vi.fn(), provisionCommunities: vi.fn(),
  },
  auth: { role: 'admin', user: { id: 2, role: 'admin', county_id: 4, county: { name: 'Nakuru' } } },
}));
vi.mock('../../services/api', () => ({ api }));
vi.mock('../../services/communityService', () => ({ communityService }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => auth }));

describe('Community administration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    communityService.listCommunities.mockResolvedValue({ items: [{ id: 3, department: 'Water', is_member: false }] });
    communityService.listCommunityAudit.mockResolvedValue({ items: [{ id: 1, action: 'provisioned', actor_name: 'County Admin', created_at: '2026-01-01T00:00:00Z' }] });
    communityService.provisionCommunities.mockResolvedValue({ created: 0 });
    api.reference.getCounties.mockResolvedValue([]);
  });

  it('retains community provisioning and audit while removing general account management', async () => {
    render(<MemoryRouter><DepartmentCommunitiesPage /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Department community provisioning' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Community audit' })).toBeTruthy();
    expect(screen.getByText('provisioned')).toBeTruthy();
    expect(screen.queryByText(/invite an account/i)).toBeNull();
    expect(screen.queryByText(/account management/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /deactivate/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Provision communities' }));
    await waitFor(() => expect(communityService.provisionCommunities).toHaveBeenCalledWith({ county_id: 4 }));
    expect((await screen.findByRole('status')).textContent).toContain('Provisioned 0 new department communities.');
    expect(communityService.listPrivateFeedback).not.toHaveBeenCalled();
  });
});
