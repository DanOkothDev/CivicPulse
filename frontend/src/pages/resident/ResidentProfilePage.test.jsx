import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import ResidentProfilePage from './ResidentProfilePage';

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../context/ToastContext', () => ({ useToast: vi.fn() }));
vi.mock('../../services/api', () => ({
  api: {
    users: { updatePreferences: vi.fn(), updateProfile: vi.fn(), deleteAccount: vi.fn() },
    reports: { list: vi.fn() },
    reference: { getAreas: vi.fn(), getCounties: vi.fn() },
  },
}));

const renderProfile = (role = 'resident') => {
  const refreshUser = vi.fn().mockResolvedValue(null);
  const logout = vi.fn();
  useAuth.mockReturnValue({
    user: {
      id: 7,
      name: 'Ada',
      email: 'ada@example.test',
      role,
      area_id: null,
      county_id: 1,
      county: { id: 1, name: 'Nairobi' },
      product_tour_enabled: true,
      feature_tips_enabled: true,
    },
    refreshUser,
    logout,
  });
  function CurrentPath() {
    const location = useLocation();
    return <span data-testid="current-path">{location.pathname}</span>;
  }
  return {
    refreshUser,
    logout,
    ...render(
      <MemoryRouter>
        <CurrentPath />
        <ResidentProfilePage />
      </MemoryRouter>,
    ),
  };
};

describe('App Guide & Preferences', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useToast.mockReturnValue({ error: vi.fn() });
    api.users.updatePreferences.mockResolvedValue({});
    api.users.updateProfile.mockResolvedValue({});
    api.users.deleteAccount.mockResolvedValue({ message: 'deleted' });
    api.reports.list.mockResolvedValue({ items: [] });
    api.reference.getAreas.mockResolvedValue([]);
    api.reference.getCounties.mockResolvedValue([
      { id: 1, name: 'Nairobi' },
      { id: 2, name: 'Kisumu' },
    ]);
  });

  it('shows the registered county and lets residents update it through the profile API', async () => {
    const user = userEvent.setup();
    renderProfile();
    expect(await screen.findByText('Nairobi')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Registered county' }), '2');
    await user.click(screen.getByRole('button', { name: 'Update county' }));

    await waitFor(() => expect(api.users.updateProfile).toHaveBeenCalledWith({ county_id: 2 }));
  });

  it('shows a role-specific feature guide with usage instructions', async () => {
    const user = userEvent.setup();
    renderProfile('resident');
    await user.click(screen.getByRole('button', { name: 'Settings' }));

    expect(screen.getByText('Report an issue')).toBeTruthy();
    expect(screen.getByText(/Choose Report from navigation/i)).toBeTruthy();
    expect(screen.getByText('Community map')).toBeTruthy();
    expect(screen.getByText('Department communities')).toBeTruthy();
    expect(screen.getByText('Public and private feedback')).toBeTruthy();
    expect(screen.queryByText('User and role management')).toBeNull();
  });

  it('shows admin tools but keeps unavailable tools out of the authority guide', async () => {
    const user = userEvent.setup();
    const authority = renderProfile('authority');
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByText('Assigned reports')).toBeTruthy();
    expect(screen.queryByText('Analytics and hotspots')).toBeNull();
    authority.unmount();

    renderProfile('admin');
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByText('County account management')).toBeTruthy();
    expect(screen.getByText('Report assignment')).toBeTruthy();
    expect(screen.getByText('Department communities')).toBeTruthy();
    expect(screen.queryByText('Official account invitations')).toBeNull();
  });

  it('serializes preference toggle requests and persists the setting', async () => {
    const user = userEvent.setup();
    let resolveUpdate;
    api.users.updatePreferences.mockImplementation(
      () => new Promise((resolve) => { resolveUpdate = resolve; }),
    );
    renderProfile();
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const toggle = screen.getByRole('button', { name: 'Toggle product tour' });

    await user.click(toggle);
    expect(toggle.disabled).toBe(true);
    fireEvent.click(toggle);
    expect(api.users.updatePreferences).toHaveBeenCalledTimes(1);
    expect(api.users.updatePreferences).toHaveBeenCalledWith({ product_tour_enabled: false });

    resolveUpdate({});
    await waitFor(() => expect(toggle.disabled).toBe(false));
  });

  it('replay enables the product tour and resets completion before opening it', async () => {
    const user = userEvent.setup();
    renderProfile();
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const openTour = vi.fn();
    window.addEventListener('civicpulse:open-onboarding', openTour);

    await user.click(screen.getByRole('button', { name: 'Replay User Journey' }));

    await waitFor(() => expect(api.users.updatePreferences).toHaveBeenCalledWith({
      product_tour_enabled: true,
      onboarding_completed: false,
    }));
    expect(openTour).toHaveBeenCalledOnce();
    window.removeEventListener('civicpulse:open-onboarding', openTour);
  });

  it('shows account deletion only for residents and explains retained attribution', async () => {
    const user = userEvent.setup();
    const resident = renderProfile();
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('heading', { name: 'Delete your account' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Delete your account' }).textContent)
      .toContain('Deleted Resident');
    resident.unmount();

    renderProfile('authority');
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.queryByRole('heading', { name: 'Delete your account' })).toBeNull();
  });

  it('requires the password and exact confirmation, then logs out after deletion', async () => {
    const user = userEvent.setup();
    const { logout } = renderProfile();
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const submit = screen.getByRole('button', { name: 'Permanently delete my account' });
    expect(submit.disabled).toBe(true);
    await user.type(screen.getByLabelText('Current password'), 'current-secret');
    expect(submit.disabled).toBe(true);
    await user.type(screen.getByLabelText(/Type DELETE MY ACCOUNT to confirm/), 'DELETE MY ACCOUNT');
    expect(submit.disabled).toBe(false);

    await user.click(submit);
    await waitFor(() => expect(api.users.deleteAccount).toHaveBeenCalledWith(
      'current-secret', 'DELETE MY ACCOUNT',
    ));
    expect(logout).toHaveBeenCalledOnce();
    expect(screen.getByTestId('current-path').textContent).toBe('/');
  });

  it('shows deletion errors and prevents duplicate submissions while pending', async () => {
    const user = userEvent.setup();
    const { logout, unmount } = renderProfile();
    let resolveDeletion;
    api.users.deleteAccount.mockImplementation(() => new Promise((resolve) => {
      resolveDeletion = resolve;
    }));
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.type(screen.getByLabelText('Current password'), 'current-secret');
    await user.type(screen.getByLabelText(/Type DELETE MY ACCOUNT to confirm/), 'DELETE MY ACCOUNT');
    const submit = screen.getByRole('button', { name: 'Permanently delete my account' });
    await user.click(submit);
    expect(screen.getByRole('button', { name: 'Deleting account…' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Deleting account…' }));
    expect(api.users.deleteAccount).toHaveBeenCalledOnce();
    resolveDeletion({});
    await waitFor(() => expect(logout).toHaveBeenCalledOnce());
    unmount();

    api.users.deleteAccount.mockRejectedValueOnce(new Error('Try again later'));
    // Remount a fresh resident session to exercise a failed request.
    const failed = renderProfile();
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.type(screen.getByLabelText('Current password'), 'current-secret');
    await user.type(screen.getByLabelText(/Type DELETE MY ACCOUNT to confirm/), 'DELETE MY ACCOUNT');
    await user.click(screen.getByRole('button', { name: 'Permanently delete my account' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Try again later');
    expect(failed.logout).not.toHaveBeenCalled();
  });
});
