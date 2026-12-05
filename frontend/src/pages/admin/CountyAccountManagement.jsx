import AccountManagementSection from './AccountManagementSection';

export default function CountyAccountManagement({ user }) {
  return <div className="space-y-5" aria-label="County account management">
    <header className="rounded-3xl border border-[#cfe9f0] bg-white/80 p-5 shadow-sm">
      <p className="text-xs font-bold uppercase tracking-wider text-[#1B8FC0]">County administration</p>
      <h2 className="mt-1 text-xl font-extrabold text-[#0B5A9C]">Accounts in {user?.county?.name || 'your county'}</h2>
      <p className="mt-1 text-sm text-[#5F5F5F]">Manage local resident and departmental accounts. Official account invitations are handled by National Administration.</p>
    </header>
    <AccountManagementSection title="Residents" role="resident" canDeactivate />
    <AccountManagementSection title="Department Authorities" role="authority" departmentFilter canDeactivate canAssignDepartment countyId={user?.county_id} />
    <AccountManagementSection title="Verifiers" role="verifier" canDeactivate />
  </div>;
}
