import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AccountManagementSection from './AccountManagementSection';
import CountyAccountManagement from './CountyAccountManagement';

const { api } = vi.hoisted(() => ({ api: {
  admin: { listUsers: vi.fn(), deactivateAccount: vi.fn(), updateUserDepartment: vi.fn() },
  reference: { getDepartments: vi.fn() },
} }));
vi.mock('../../services/api', () => ({ api }));

const account = (id, role = 'resident', county = 'Nairobi') => ({
  id, name: `Person ${id}`, email: `person${id}@example.test`, role,
  county_id: 1, county: { name: county }, department_id: null, department: null,
});

describe('administrative account tables', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.admin.listUsers.mockResolvedValue([account(1)]);
    api.reference.getDepartments.mockResolvedValue([{ id: 7, name: 'Water' }]);
  });

  it('requests role-filtered server pages, searches the page, and advances when a page is full', async () => {
    api.admin.listUsers.mockResolvedValueOnce(Array.from({ length: 20 }, (_, index) => account(index + 1)))
      .mockResolvedValueOnce([account(21)]);
    render(<AccountManagementSection title="Residents" role="resident" canDeactivate />);
    expect(await screen.findByText('Person 1')).toBeTruthy();
    expect(api.admin.listUsers).toHaveBeenNthCalledWith(1, { role: 'resident', page: 1, per_page: 20 });

    fireEvent.change(screen.getByPlaceholderText('Search this page'), { target: { value: 'Person 19' } });
    expect(screen.getByText('Person 19')).toBeTruthy();
    expect(screen.queryByText('Person 1', { exact: true })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText('Search this page'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(api.admin.listUsers).toHaveBeenNthCalledWith(2, { role: 'resident', page: 2, per_page: 20 }));
    expect(await screen.findByText('Person 21')).toBeTruthy();
  });

  it('shows loading, empty, and API error states', async () => {
    let finish;
    api.admin.listUsers.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const { rerender } = render(<AccountManagementSection title="Verifiers" role="verifier" />);
    expect(screen.getByRole('status').textContent).toContain('Loading');
    finish([]);
    expect(await screen.findByText('No verifiers found.')).toBeTruthy();
    api.admin.listUsers.mockRejectedValueOnce(new Error('Connection unavailable'));
    rerender(<AccountManagementSection title="Authorities" role="authority" />);
    expect((await screen.findByRole('alert')).textContent).toContain('Connection unavailable');
  });

  it('updates an authority department through the county assignment endpoint', async () => {
    api.admin.listUsers.mockResolvedValue([{
      ...account(5, 'authority'), department_id: 6, department: { name: 'Roads' },
    }]);
    api.admin.updateUserDepartment.mockResolvedValue({});
    render(<AccountManagementSection title="Department Authorities" role="authority" canAssignDepartment countyId={1} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Change department' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Department for Person 5' }), { target: { value: '7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.admin.updateUserDepartment).toHaveBeenCalledWith(5, 7));
  });

  it('asks for confirmation before deactivating an account', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    api.admin.deactivateAccount.mockResolvedValue({});
    render(<AccountManagementSection title="Residents" role="resident" canDeactivate />);
    fireEvent.click(await screen.findByRole('button', { name: 'Deactivate Person 1' }));
    expect(confirm).toHaveBeenCalledWith("Deactivate Person 1's account? They will no longer be able to sign in.");
    expect(api.admin.deactivateAccount).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate Person 1' }));
    await waitFor(() => expect(api.admin.deactivateAccount).toHaveBeenCalledWith(1));
  });

  it('shows separate county categories without invitation or role-promotion controls', async () => {
    render(<CountyAccountManagement user={{ county_id: 1, county: { name: 'Nairobi' } }} />);
    expect(await screen.findByRole('heading', { name: 'Residents' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Department Authorities' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Verifiers' })).toBeTruthy();
    expect(screen.queryByText(/invite/i)).toBeNull();
    expect(screen.queryByText(/promote/i)).toBeNull();
    await waitFor(() => expect(api.admin.listUsers).toHaveBeenCalledWith({ role: 'resident', page: 1, per_page: 20 }));
    expect(api.admin.listUsers).toHaveBeenCalledWith({ role: 'authority', page: 1, per_page: 20 });
    expect(api.admin.listUsers).toHaveBeenCalledWith({ role: 'verifier', page: 1, per_page: 20 });
    expect(api.reference.getDepartments).toHaveBeenCalledWith(1);
  });
});
