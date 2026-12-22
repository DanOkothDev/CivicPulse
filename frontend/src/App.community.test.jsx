import React from 'react';
import { render, screen } from '@testing-library/react';
import { Outlet } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from './context/AuthContext';
import { useToast } from './context/ToastContext';
import { communityService } from './services/communityService';
import App from './App';

vi.mock('./context/AuthContext', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: vi.fn(),
}));
vi.mock('./context/ToastContext', () => ({ ToastProvider: ({ children }) => children, useToast: vi.fn() }));
vi.mock('./components/layout/AppLayout', () => ({ default: () => <Outlet /> }));
vi.mock('./pages/admin/AdminDashboardPage', () => ({ default: () => <h1>County Admin workspace</h1> }));
vi.mock('./pages/admin/NationalAdminDashboard', () => ({ default: () => <h1>National Admin workspace</h1> }));
vi.mock('./pages/resident/MyDraftsPage', () => ({ default: () => <h1>My private drafts</h1> }));
vi.mock('./pages/community/DepartmentCommunitiesPage', () => ({ default: () => <h1>Department communities</h1> }));
vi.mock('./pages/community/DepartmentCommunityPage', () => ({ default: () => <h1>Department community details</h1> }));
vi.mock('./services/communityService', () => ({
  communityService: { listCommunities: vi.fn(), listPrivateFeedback: vi.fn() },
}));

describe('Community route access', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/communities');
    useToast.mockReturnValue({ success: vi.fn(), error: vi.fn() });
    communityService.listCommunities.mockResolvedValue({ items: [] });
    communityService.listPrivateFeedback.mockResolvedValue({ items: [] });
  });

  it('allows residents into the authenticated Communities route', async () => {
    useAuth.mockReturnValue({
      isAuthenticated: true,
      loading: false,
      role: 'resident',
      user: { id: 3, role: 'resident', county_id: 1 },
    });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Department communities' })).toBeTruthy();
  });

  it('allows residents into the protected My Drafts route', () => {
    window.history.replaceState({}, '', '/my-drafts');
    useAuth.mockReturnValue({
      isAuthenticated: true,
      loading: false,
      role: 'resident',
      user: { id: 3, role: 'resident', county_id: 1 },
    });
    render(<App />);
    expect(screen.getByRole('heading', { name: 'My private drafts' })).toBeTruthy();
  });

  it('redirects National Admin away from the protected My Drafts route', () => {
    window.history.replaceState({}, '', '/my-drafts');
    useAuth.mockReturnValue({
      isAuthenticated: true,
      loading: false,
      role: 'admin',
      user: { id: 3, role: 'admin', county_id: null },
    });
    render(<App />);
    expect(screen.getByRole('heading', { name: 'National Admin workspace' })).toBeTruthy();
  });

  it('blocks non-resident roles from the Communities route', () => {
    useAuth.mockReturnValue({
      isAuthenticated: true,
      loading: false,
      role: 'admin',
      user: { id: 3, role: 'admin', county_id: null },
    });
    render(<App />);
    expect(screen.getByText('Access Restricted (403)')).toBeTruthy();
    expect(communityService.listCommunities).not.toHaveBeenCalled();
  });

  it.each([
    ['county administrator', { role: 'admin', county_id: 4 }, '/authority/assigned'],
    ['county administrator', { role: 'admin', county_id: 4 }, '/verifier/queue'],
    ['national administrator', { role: 'admin', county_id: null }, '/authority/community'],
    ['national administrator', { role: 'admin', county_id: null }, '/verifier/community'],
  ])('blocks direct operational route access for %s at %s', (_label, user, path) => {
    window.history.replaceState({}, '', path);
    useAuth.mockReturnValue({ isAuthenticated: true, loading: false, role: user.role, user });
    render(<App />);
    expect(screen.getByText('Access Restricted (403)')).toBeTruthy();
  });

  it.each([
    [{ role: 'admin', county_id: 4 }, 'County Admin workspace'],
    [{ role: 'admin', county_id: null }, 'National Admin workspace'],
  ])('routes administrator scope to its distinct workspace', (user, heading) => {
    window.history.replaceState({}, '', '/admin');
    useAuth.mockReturnValue({ isAuthenticated: true, loading: false, role: user.role, user });
    render(<App />);
    expect(screen.getByRole('heading', { name: heading })).toBeTruthy();
  });

  it('allows County Admin Community oversight and blocks National Admin direct URLs', () => {
    window.history.replaceState({}, '', '/admin/community');
    useAuth.mockReturnValue({ isAuthenticated: true, loading: false, role: 'admin', user: { role: 'admin', county_id: 4 } });
    const { unmount } = render(<App />);
    expect(screen.getByRole('heading', { name: 'Department communities' })).toBeTruthy();
    unmount();

    window.history.replaceState({}, '', '/admin/community/5');
    useAuth.mockReturnValue({ isAuthenticated: true, loading: false, role: 'admin', user: { role: 'admin', county_id: null } });
    render(<App />);
    expect(screen.getByText('Access Restricted (403)')).toBeTruthy();
  });
});
