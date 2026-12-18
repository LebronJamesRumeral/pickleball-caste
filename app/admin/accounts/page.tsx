import type { Metadata } from 'next'
import { AccountManagement } from '@/components/admin/account-management'

export const metadata: Metadata = {
  title: 'Manage Accounts | RALLY 7',
  description: 'Manage RALLY 7 user accounts, roles, and role-based booking rates.',
}

export default function AdminAccountsPage() {
  return <AccountManagement />
}
