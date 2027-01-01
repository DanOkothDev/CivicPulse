import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RegisterPage from './RegisterPage';
import { api } from '../../services/api';

vi.mock('../../services/api', () => ({
  api: {
    auth: {
      register: vi.fn(),
      resendVerification: vi.fn(),
    },
    reference: {
      getCounties: vi.fn(),
      getAreas: vi.fn(),
    },
  },
}));

const COUNTIES = [
  { id: 30, name: 'Nairobi', code: '047' },
  { id: 12, name: 'Kisumu', code: '042' },
  { id: 19, name: 'Mombasa', code: '001' },
];

const AREAS = [
  { id: 101, name: 'Westlands', county_id: 30, boundary: null },
  { id: 102, name: 'Langata', county_id: 30, boundary: null },
  { id: 201, name: 'Kondele', county_id: 12, boundary: null },
  { id: 301, name: 'Legacy Unassigned', county_id: null, boundary: null },
];

async function renderLoadedRegisterPage() {
  render(<MemoryRouter><RegisterPage /></MemoryRouter>);
  await screen.findByRole('option', { name: 'Nairobi' });
}

function fillRequiredTextFields({
  name = 'Amina Resident',
  email = 'amina@example.test',
  password = 'safe-password-123',
  confirmPassword = password,
} = {}) {
  fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: name } });
  fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: email } });
  fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: password } });
  fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: confirmPassword } });
}

describe('resident registration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.reference.getCounties.mockResolvedValue(COUNTIES);
    api.reference.getAreas.mockResolvedValue(AREAS);
  });

  it('renders all six registration fields and loads counties', async () => {
    await renderLoadedRegisterPage();

    expect(screen.getByLabelText(/full name/i)).toBeTruthy();
    expect(screen.getByLabelText(/email address/i)).toBeTruthy();
    expect(screen.getByLabelText(/^county/i)).toBeTruthy();
    expect(screen.getByLabelText(/^ward/i)).toBeTruthy();
    expect(screen.getByLabelText(/^password/i)).toBeTruthy();
    expect(screen.getByLabelText(/confirm password/i)).toBeTruthy();
    expect(screen.getByRole('checkbox').checked).toBe(true);
    expect(api.reference.getCounties).toHaveBeenCalledTimes(1);
    expect(api.reference.getAreas).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('option', { name: 'Kisumu' })).toBeTruthy();
  });

  it('shows county loading errors and retries successfully', async () => {
    api.reference.getCounties
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValueOnce(COUNTIES);

    render(<MemoryRouter><RegisterPage /></MemoryRouter>);

    expect(await screen.findByText(/could not load counties: network unavailable/i)).toBeTruthy();
    expect(screen.getByLabelText(/^county/i).disabled).toBe(true);
    expect(screen.getByRole('button', { name: /create resident account/i }).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /try loading counties again/i }));

    await screen.findByRole('option', { name: 'Nairobi' });
    expect(api.reference.getCounties).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText(/^county/i).disabled).toBe(false);
  });

  it('filters wards by selected county, clears ward on change, and handles empty counties', async () => {
    await renderLoadedRegisterPage();

    const countySelect = screen.getByLabelText(/^county/i);
    const wardSelect = screen.getByLabelText(/^ward/i);
    expect(wardSelect.disabled).toBe(true);

    fireEvent.change(countySelect, { target: { value: '30' } });
    expect(wardSelect.disabled).toBe(false);
    expect(screen.getByRole('option', { name: 'Westlands' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Langata' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Kondele' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'Legacy Unassigned' })).toBeNull();

    fireEvent.change(wardSelect, { target: { value: '101' } });
    expect(wardSelect.value).toBe('101');

    fireEvent.change(countySelect, { target: { value: '12' } });
    expect(wardSelect.value).toBe('');
    expect(screen.getByRole('option', { name: 'Kondele' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Westlands' })).toBeNull();

    fireEvent.change(countySelect, { target: { value: '19' } });
    expect(wardSelect.value).toBe('');
    expect(wardSelect.disabled).toBe(true);
    expect(screen.getByText(/no wards listed for this county yet/i)).toBeTruthy();
  });

  it('toggles visibility for password and confirm password fields', async () => {
    await renderLoadedRegisterPage();
    const passwordInput = screen.getByLabelText(/^password/i);
    const confirmInput = screen.getByLabelText(/confirm password/i);
    expect(passwordInput.type).toBe('password');
    expect(confirmInput.type).toBe('password');

    fireEvent.click(screen.getByRole('button', { name: /show passwords/i }));
    expect(passwordInput.type).toBe('text');
    expect(confirmInput.type).toBe('text');

    fireEvent.click(screen.getByRole('button', { name: /hide passwords/i }));
    expect(passwordInput.type).toBe('password');
    expect(confirmInput.type).toBe('password');
  });

  it('prevents submission when passwords do not match or are shorter than 10 characters', async () => {
    await renderLoadedRegisterPage();
    fireEvent.change(screen.getByLabelText(/^county/i), { target: { value: '30' } });

    fillRequiredTextFields({ password: 'short123', confirmPassword: 'short123' });
    fireEvent.click(screen.getByRole('button', { name: /create resident account/i }));
    expect(await screen.findByText(/between 10 and 128 characters/i)).toBeTruthy();
    expect(api.auth.register).not.toHaveBeenCalled();

    fillRequiredTextFields({ password: 'safe-password-123', confirmPassword: 'different-password' });
    fireEvent.click(screen.getByRole('button', { name: /create resident account/i }));
    expect(await screen.findByText(/passwords do not match/i)).toBeTruthy();
    expect(api.auth.register).not.toHaveBeenCalled();
  });

  it('disables submission when reporting terms are unchecked', async () => {
    await renderLoadedRegisterPage();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByRole('button', { name: /create resident account/i }).disabled).toBe(true);
  });

  it('submits full payload with selected county and optional ward and shows verification instructions', async () => {
    api.auth.register.mockResolvedValue({ message: 'Registration received.', email_status: 'queued' });
    await renderLoadedRegisterPage();

    fillRequiredTextFields();
    fireEvent.change(screen.getByLabelText(/^county/i), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText(/^ward/i), { target: { value: '101' } });
    fireEvent.click(screen.getByRole('button', { name: /create resident account/i }));

    await screen.findByRole('heading', { name: /check your email/i });
    expect(api.auth.register).toHaveBeenCalledWith({
      name: 'Amina Resident',
      email: 'amina@example.test',
      password: 'safe-password-123',
      county_id: 30,
      area_id: 101,
    });
  });

  it('omits area_id when ward is skipped and preserves email verification resend flow', async () => {
    api.auth.register.mockResolvedValue({ email_status: 'unavailable' });
    api.auth.resendVerification.mockResolvedValue({});
    await renderLoadedRegisterPage();

    fillRequiredTextFields({ name: 'Amina' });
    fireEvent.change(screen.getByLabelText(/^county/i), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: /create resident account/i }));

    await screen.findByRole('heading', { name: /check your email/i });
    expect(screen.getByText(/could not queue the verification email/i)).toBeTruthy();
    expect(api.auth.register).toHaveBeenCalledWith({
      name: 'Amina',
      email: 'amina@example.test',
      password: 'safe-password-123',
      county_id: 30,
    });

    fireEvent.click(screen.getByRole('button', { name: /resend verification email/i }));
    await waitFor(() => expect(api.auth.resendVerification).toHaveBeenCalledWith('amina@example.test'));
  });

  it('allows registration when the wards API fails', async () => {
    api.reference.getAreas.mockRejectedValueOnce(new Error('Network unavailable'));
    api.auth.register.mockResolvedValue({ message: 'Registration received.', email_status: 'queued' });

    await renderLoadedRegisterPage();
    fillRequiredTextFields();
    fireEvent.change(screen.getByLabelText(/^county/i), { target: { value: '30' } });

    const wardSelect = screen.getByLabelText(/^ward/i);
    await waitFor(() => expect(screen.getByRole('option', { name: 'Wards unavailable' })).toBeTruthy());
    expect(wardSelect.disabled).toBe(true);
    expect(screen.getByText(/you can continue without choosing a ward/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /create resident account/i }));

    await screen.findByRole('heading', { name: /check your email/i });
    expect(api.auth.register).toHaveBeenCalledWith({
      name: 'Amina Resident',
      email: 'amina@example.test',
      password: 'safe-password-123',
      county_id: 30,
    });
    expect('area_id' in api.auth.register.mock.calls[0][0]).toBe(false);
  });
});
