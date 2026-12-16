import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RegisterPage from './RegisterPage';
import { api } from '../../services/api';

vi.mock('../../services/api', () => ({ api: { auth: { register: vi.fn(), resendVerification: vi.fn() } } }));

describe('resident registration', () => {
  beforeEach(() => vi.clearAllMocks());
  it('submits resident details and displays verification instructions', async () => {
    api.auth.register.mockResolvedValue({ message: 'Registration received.' });
    render(<MemoryRouter><RegisterPage/></MemoryRouter>);
    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Amina Resident' } });
    fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: 'amina@example.test' } });
    fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'safe-password-123' } });
    fireEvent.click(screen.getByRole('button', { name: /create resident account/i }));
    await screen.findByRole('heading', { name: /check your email/i });
    expect(api.auth.register).toHaveBeenCalledWith({ name: 'Amina Resident', email: 'amina@example.test', password: 'safe-password-123' });
  });
  it('supports requesting another verification email', async () => {
    api.auth.register.mockResolvedValue({}); api.auth.resendVerification.mockResolvedValue({});
    render(<MemoryRouter><RegisterPage/></MemoryRouter>);
    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Amina' } });
    fireEvent.change(screen.getByLabelText(/email address/i), { target: { value: 'amina@example.test' } });
    fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'safe-password-123' } });
    fireEvent.click(screen.getByRole('button', { name: /create resident account/i }));
    await screen.findByRole('heading', { name: /check your email/i });
    fireEvent.click(screen.getByRole('button', { name: /resend verification email/i }));
    await waitFor(() => expect(api.auth.resendVerification).toHaveBeenCalledWith('amina@example.test'));
  });
});
