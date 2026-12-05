import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import NationalAdminDashboard from './NationalAdminDashboard';

const { api, toast } = vi.hoisted(() => ({
  api: {
    reference: { getCounties: vi.fn(), getDepartments: vi.fn() },
    admin: { listUsers: vi.fn() },
    community: { inviteAccount: vi.fn() },
  },
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('../../services/api', () => ({ api }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => toast }));

describe('National Admin workspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.reference.getCounties.mockResolvedValue([{ id: 1, name: 'Nairobi' }]);
    api.reference.getDepartments.mockResolvedValue([{ id: 7, name: 'Water' }]);
    api.admin.listUsers.mockResolvedValue([]);
    api.community.inviteAccount.mockResolvedValue({
      id: 8, email: 'official@example.test', role: 'authority', county_id: 1,
      expires_at: '2027-01-01T00:00:00+00:00', status: 'sent',
    });
  });

  it('shows separated official account categories and requests the selected role only', async () => {
    render(<MemoryRouter initialEntries={['/admin?tab=authorities']}><NationalAdminDashboard /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Department Authorities' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'County Administrators' })).toBeNull();
    expect(api.admin.listUsers).toHaveBeenCalledWith({ role: 'authority', page: 1, per_page: 20 });
  });

  it('sends a secure official invitation and handles the current invitation response', async () => {
    render(<MemoryRouter initialEntries={['/admin?tab=invite']}><NationalAdminDashboard /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Amina Official' } });
    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'official@example.test' } });
    fireEvent.change(screen.getByLabelText('Account type'), { target: { value: 'authority' } });
    await screen.findByRole('option', { name: 'Nairobi' });
    fireEvent.change(screen.getByLabelText('County'), { target: { value: '1' } });
    await waitFor(() => expect(api.reference.getDepartments).toHaveBeenCalledWith(1));
    fireEvent.change(await screen.findByLabelText('Department'), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send secure invitation' }));
    await waitFor(() => expect(api.community.inviteAccount).toHaveBeenCalledWith({
      name: 'Amina Official', email: 'official@example.test', role: 'authority', county_id: 1, department_id: 7,
    }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('Invitation sent to official@example.test')));
    expect(screen.queryByText(/temporary password/i)).toBeNull();
  });
});
