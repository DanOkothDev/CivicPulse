import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import Sidebar from './Sidebar';
import MobileNavigation from './MobileNavigation';

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/NotificationContext', () => ({ useNotifications: vi.fn() }));

describe('Community navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useNotifications.mockReturnValue({ unreadCount: 0 });
  });

  it('adds Communities to resident sidebar and prioritizes it on mobile', () => {
    useAuth.mockReturnValue({ role: 'resident', user: { role: 'resident', county_id: 2 } });
    render(<MemoryRouter><Sidebar /><MobileNavigation /></MemoryRouter>);
    const links = screen.getAllByRole('link', { name: 'Communities' });
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('/communities');
    expect(screen.getByRole('link', { name: 'Community' }).getAttribute('href')).toBe('/communities');
    const draftLinks = screen.getAllByRole('link', { name: 'My Drafts' });
    expect(draftLinks).toHaveLength(2);
    expect(draftLinks.every((link) => link.getAttribute('href') === '/my-drafts')).toBe(true);
    const mapLinks = screen.getAllByRole('link', { name: 'Community Map' });
    expect(mapLinks).toHaveLength(1); // Desktop map remains available.
    const mobile = screen.getAllByRole('navigation').at(-1);
    expect(within(mobile).getByRole('link', { name: 'Dashboard' })).toBeTruthy();
    expect(within(mobile).getByRole('link', { name: 'Report' })).toBeTruthy();
    expect(within(mobile).getByRole('link', { name: 'Alerts' })).toBeTruthy();
    expect(within(mobile).getByRole('link', { name: 'Profile' })).toBeTruthy();
    expect(within(mobile).queryByRole('link', { name: 'Map' })).toBeNull();
  });

  it('provides an assigned Community entry point on staff mobile navigation', () => {
    useAuth.mockReturnValue({ role: 'verifier', user: { role: 'verifier', county_id: 2 } });
    render(<MemoryRouter><MobileNavigation /></MemoryRouter>);
    const mobile = screen.getByRole('navigation');
    expect(within(mobile).getByRole('link', { name: 'Map' })).toBeTruthy();
    expect(within(mobile).getByRole('link', { name: 'Community' }).getAttribute('href')).toBe('/verifier/community');
    expect(within(mobile).queryByRole('link', { name: 'Report' })).toBeNull();
  });

  it('shows county administration links without invitations or operational verifier access', () => {
    useAuth.mockReturnValue({ role: 'admin', user: { role: 'admin', county_id: 2 } });
    render(<MemoryRouter><Sidebar /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'County Admin workspace' }).getAttribute('href')).toBe('/admin');
    expect(screen.getByRole('link', { name: 'County accounts' }).getAttribute('href')).toBe('/admin?tab=users');
    expect(screen.queryByRole('link', { name: 'Official account invitations' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Triage & Verification' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Community oversight' }).getAttribute('href')).toBe('/admin/community');
  });

  it('shows National Admin invitations instead of county account management', () => {
    useAuth.mockReturnValue({ role: 'admin', user: { role: 'admin', county_id: null } });
    render(<MemoryRouter><Sidebar /><MobileNavigation /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'National Admin workspace' }).getAttribute('href')).toBe('/admin');
    expect(screen.getByRole('link', { name: 'Official account invitations' }).getAttribute('href')).toBe('/admin?tab=invite');
    expect(screen.queryByRole('link', { name: 'County accounts' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Community oversight' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Community' })).toBeNull();
  });

  it('highlights only the selected administrator dashboard link for a query tab', () => {
    useAuth.mockReturnValue({ role: 'admin', user: { role: 'admin', county_id: 2 } });
    render(<MemoryRouter initialEntries={['/admin?tab=users']}><Sidebar /></MemoryRouter>);
    const selected = screen.getByRole('link', { name: 'County accounts' });
    const workspace = screen.getByRole('link', { name: 'County Admin workspace' });
    const analytics = screen.getByRole('link', { name: 'Advanced analytics' });
    expect(selected.className).toContain('text-white');
    expect(selected.className).toContain('cursor-pointer');
    expect(selected.getAttribute('aria-current')).toBe('page');
    expect(workspace.className).not.toContain('text-white');
    expect(workspace.hasAttribute('aria-current')).toBe(false);
    expect(analytics.className).not.toContain('text-white');
    expect(analytics.hasAttribute('aria-current')).toBe(false);
  });
});
