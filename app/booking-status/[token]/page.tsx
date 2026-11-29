import { BookingStatus } from '@/components/booking/booking-status'

export default async function BookingStatusPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  return <BookingStatus token={token} />
}
