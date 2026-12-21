export const RESIDENT_TABS = [
  { route: 'home', label: 'Home', icon: 'home-outline' },
  { route: 'captures', label: 'My Captures', icon: 'images-outline' },
  { route: 'drafts', label: 'My Drafts', icon: 'document-text-outline' },
  { route: 'reports', label: 'My Reports', icon: 'clipboard-outline' },
] as const;

export type ResidentTab = (typeof RESIDENT_TABS)[number]['route'];
