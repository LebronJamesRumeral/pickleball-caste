import { Analytics } from '@vercel/analytics/next'
import type { CSSProperties } from 'react'
import type { Metadata, Viewport } from 'next'
import { brandColors } from '@/lib/mock-data'
import { ToastProvider } from '@/components/ui/toast-provider'
import { ForcedPasswordChange } from '@/components/auth/forced-password-change'
import { Inter, Poppins } from 'next/font/google'
import './globals.css'
const inter=Inter({subsets:['latin'],variable:'--font-inter'})
const poppins=Poppins({subsets:['latin'],weight:['400','500','600','700'],variable:'--font-poppins'})
export const metadata:Metadata={title:'RALLY 7 Castillejos Pickleball Court | Book a Court',description:'Book one of seven pickleball courts at RALLY 7 in Castillejos, Zambales. Open daily from 6:00 AM to 12:00 MN with paddle rental and easy QR payment.',generator:'v0.app'}
export const viewport:Viewport={colorScheme:'dark',themeColor:brandColors.background}
const colorToRgb=(hex:string)=>{const value=hex.replace('#','');return `${Number.parseInt(value.slice(0,2),16)},${Number.parseInt(value.slice(2,4),16)},${Number.parseInt(value.slice(4,6),16)}`}
const brandStyle={
  '--brand-background':brandColors.background,
  '--brand-surface':brandColors.surface,
  '--brand-border':brandColors.border,
  '--brand-violet':brandColors.violet,
  '--brand-pink':brandColors.pink,
  '--brand-pink-hover':brandColors.pinkHover,
  '--brand-green':brandColors.green,
  '--brand-green-hover':brandColors.greenHover,
  '--brand-text':brandColors.text,
  '--brand-muted':brandColors.muted,
  '--brand-disabled':brandColors.disabled,
  '--brand-background-rgb':colorToRgb(brandColors.background),
  '--brand-surface-rgb':colorToRgb(brandColors.surface),
  '--brand-border-rgb':colorToRgb(brandColors.border),
  '--brand-violet-rgb':colorToRgb(brandColors.violet),
  '--brand-pink-rgb':colorToRgb(brandColors.pink),
  '--brand-green-rgb':colorToRgb(brandColors.green),
  '--brand-text-rgb':colorToRgb(brandColors.text),
  '--brand-muted-rgb':colorToRgb(brandColors.muted),
  '--brand-disabled-rgb':colorToRgb(brandColors.disabled),
  '--pink-rgb':colorToRgb(brandColors.pink),
  '--violet-rgb':colorToRgb(brandColors.violet),
  '--green-rgb':colorToRgb(brandColors.green),
  '--background-rgb':colorToRgb(brandColors.background),
  '--glow-pink':`rgba(${colorToRgb(brandColors.pink)},0.35)`,
  '--glow-green':`rgba(${colorToRgb(brandColors.green)},0.3)`,
} as CSSProperties
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en" style={brandStyle}><body className={`${inter.variable} ${poppins.variable} antialiased`}><ToastProvider>{children}<ForcedPasswordChange/>{process.env.NODE_ENV==='production'&&<Analytics/>}</ToastProvider></body></html>}
