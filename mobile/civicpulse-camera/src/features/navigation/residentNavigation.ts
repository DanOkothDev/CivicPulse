export const RESIDENT_TABS = [
  { route: 'home', label: 'Home', icon: 'home-outline' },
  { route: 'captures', label: 'Captures', icon: 'images-outline' },
  { route: 'claim', label: 'Claim Captures', icon: 'person-add-outline' },
  { route: 'drafts', label: 'Drafts', icon: 'document-text-outline' },
  { route: 'reports', label: 'Reports', icon: 'clipboard-outline' },
] as const;

export type ResidentTab = (typeof RESIDENT_TABS)[number]['route'];
