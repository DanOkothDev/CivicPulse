import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import NationalAdminProfile from './NationalAdminProfile';
import { api } from '../../services/api';

const refreshUser = vi.fn();
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({
  user: { id: 1, name: 'National Admin', email: 'national@example.test', role: 'admin', county_id: null, product_tour_enabled: true, feature_tips_enabled: true },
  refreshUser,
}) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock('../../services/api', () => ({ api: { users: { updatePreferences: vi.fn() } } }));

describe('National Admin guide and preferences', () => {
  beforeEach(() => { vi.clearAllMocks(); api.users.updatePreferences.mockResolvedValue({}); });

  it('shows national scope guidance and links without county community provisioning', () => {
    render(<MemoryRouter><NationalAdminProfile /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'National Admin feature guide' })).toBeTruthy();
    expect(screen.getByText('Official account invitations')).toBeTruthy();
    expect(screen.getByText('National oversight')).toBeTruthy();
    expect(screen.queryByText('Department communities')).toBeNull();
    expect(screen.getByRole('button', { name: 'Replay National Admin tour' })).toBeTruthy();
  });

  it('saves national account guidance preferences', async () => {
    render(<MemoryRouter><NationalAdminProfile /></MemoryRouter>);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Feature tips' }));
    await waitFor(() => expect(api.users.updatePreferences).toHaveBeenCalledWith({ feature_tips_enabled: false }));
  });
});
