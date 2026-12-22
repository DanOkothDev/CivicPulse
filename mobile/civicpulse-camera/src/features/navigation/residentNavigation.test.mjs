import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RESIDENT_TABS } from './residentNavigation.ts';

describe('resident navigation', () => {
  it('provides separate Home, Captures, Claim Captures, Drafts, and Reports destinations', () => {
    assert.deepEqual(
      RESIDENT_TABS.map(({ route, label }) => ({ route, label })),
      [
        { route: 'home', label: 'Home' },
        { route: 'captures', label: 'My Captures' },
        { route: 'claim', label: 'Claim Captures' },
        { route: 'drafts', label: 'My Drafts' },
        { route: 'reports', label: 'My Reports' },
      ],
    );
  });
});
