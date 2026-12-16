import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import VerifyEmailPage from './VerifyEmailPage';
import { api } from '../../services/api';

vi.mock('../../services/api', () => ({ api: { auth: { verifyEmail: vi.fn(), resendVerification: vi.fn() } } }));

describe('email verification screen', () => {
  it('confirms a valid token and provides a sign-in path', async () => {
    api.auth.verifyEmail.mockResolvedValue({ status: 'verified' });
    window.history.replaceState({}, '', '/verify-email#token=one-time-token');
    render(<MemoryRouter><VerifyEmailPage/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Email verified' })).toBeTruthy();
    expect(api.auth.verifyEmail).toHaveBeenCalledWith('one-time-token');
    expect(screen.getByRole('link', { name: /go to sign in/i })).toBeTruthy();
  });

  it('shows expired-link guidance and accepts a resend request', async () => {
    api.auth.verifyEmail.mockRejectedValue({ code: 'verification_token_expired' });
    api.auth.resendVerification.mockResolvedValue({});
    window.history.replaceState({}, '', '/verify-email#token=expired-token');
    render(<MemoryRouter><VerifyEmailPage/></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Link expired' })).toBeTruthy();
    expect(api.auth.verifyEmail).toHaveBeenCalledWith('expired-token');
    expect(screen.getByLabelText(/account email/i)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/account email/i), { target: { value: 'resident@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: /resend verification email/i }));
    await waitFor(() => expect(api.auth.resendVerification).toHaveBeenCalledWith('resident@example.test'));
  });
});
