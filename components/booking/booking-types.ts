export type Availability = {
  court_number: number
  start_time: string
  end_time: string
  status: string
}

export type BookingAccount = {
  id: string
  name: string
  full_name: string
  email: string
  mobile: string
  role: string
  role_name: string
}

export type BookingRate = {
  service_unit_price: number
  discount_percent: number
  role_name: string
  is_authorized: boolean
}

export type BusinessHours = {
  day_of_week: number
  open_time: string
  close_time: string
  is_closed: boolean
}

export type CustomerDetails = {
  name: string
  email: string
  phone: string
  notes: string
}

export type BookingFieldErrors = Partial<Record<keyof CustomerDetails, string>>

export type RoleServiceLink = {
  key: string
  service_id: string | null
}

export type Service = {
  id: string
  name: string
  description: string
  duration_minutes: number
  price: number
  is_active: boolean
  required_role_key: string | null
}

export type WizardProgress = {
  service_id: string
  date: string
  duration_hours: number
  court_preference: number | null
  selected_hour: number | null
  step: number
  status_token?: string
  assigned_court: number | null
  held_unit_price?: number | null
  customer?: Partial<CustomerDetails>
}