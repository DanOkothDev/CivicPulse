import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import RegisterPage from './RegisterPage';

describe('administrator-controlled account creation',()=>{
  it('explains that accounts require an invitation',()=>{
    render(<MemoryRouter><RegisterPage/></MemoryRouter>);
    expect(screen.getByRole('heading',{name:'Invitation required'})).toBeTruthy();
    expect(screen.getByText(/created by authorized administrators/i)).toBeTruthy();
    expect(screen.queryByLabelText(/password/i)).toBeNull();
  });
});
