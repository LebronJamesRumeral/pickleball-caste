import type { Metadata } from 'next'
import { LiveBookingWizard } from '@/components/booking/live-booking-wizard'
export const metadata:Metadata={title:'Book a Court | RALLY 7 Castillejos',description:'Choose from seven pickleball courts in Castillejos, Zambales. Open daily from 6 AM to 12 MN.'}
export default function BookPage(){return <LiveBookingWizard/>}
