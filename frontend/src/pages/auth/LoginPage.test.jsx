import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LoginPage from './LoginPage';

const login = vi.fn();
const error = vi.fn();
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ login }) }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ error, success: vi.fn() }) }));

describe('revoked account login', () => {
  beforeEach(() => {
    login.mockReset();
    error.mockReset();
  });

  it('shows a dedicated account notice and review action', async () => {
    login.mockRejectedValue(Object.assign(new Error('Revoked'), { code: 'account_revoked' }));
    render(<MemoryRouter><LoginPage /></MemoryRouter>);

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'resident@example.test' } });
    fireEvent.change(screen.getByLabelText('Password *'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByRole('heading', { name: /this account has been revoked/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /request a review/i }));
    expect(screen.getByRole('status').textContent).toMatch(/contact the administrator/i);
    expect(error).not.toHaveBeenCalled();
  });
});

describe('unverified resident login', () => {
  beforeEach(() => { login.mockReset(); error.mockReset(); });
  it('guides the resident to email verification with their email prefilled', async () => {
    login.mockRejectedValue(Object.assign(new Error('Verify your email'), { code: 'email_not_verified' }));
    render(<MemoryRouter><LoginPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'resident@example.test' } });
    fireEvent.change(screen.getByLabelText('Password *'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByRole('heading', { name: /verify your email first/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /verify or resend email/i }).getAttribute('href'))
      .toBe('/verify-email?email=resident%40example.test');
  });
});
