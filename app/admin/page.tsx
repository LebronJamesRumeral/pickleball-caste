import type { Metadata } from 'next'
import { SupabaseAdminDashboard } from '@/components/admin/supabase-admin-dashboard'
export const metadata:Metadata={title:'Staff Portal | RALLY 7',description:'Manage court bookings, court assignments, and payments for RALLY 7 in Castillejos, Zambales.'}
export default function AdminPage(){return <SupabaseAdminDashboard/>}
