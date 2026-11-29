import type { Metadata } from 'next'
import { AdminLogin } from '@/components/admin/admin-login'

export const metadata: Metadata = {
  title: 'Staff Sign In | RALLY 7',
  description: 'Sign in to the RALLY 7 court administration dashboard.',
}

export default function AdminLoginPage() {
  return <AdminLogin />
}
