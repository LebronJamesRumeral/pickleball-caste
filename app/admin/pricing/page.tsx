import type { Metadata } from 'next'
import { PricingManagement } from '@/components/admin/pricing-management'

export const metadata: Metadata = {
  title: 'Manage Pricing | RALLY 7',
  description: 'Manage public booking rates and add-on pricing for RALLY 7.',
}

export default function AdminPricingPage() {
  return <PricingManagement />
}
