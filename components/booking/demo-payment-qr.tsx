'use client'

import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { PickleballLoader } from '@/components/ui/pickleball-loader'

type DemoPaymentQrProps = {
  reference?: string
  amount?: number
}

export function DemoPaymentQr({ reference = 'DEMO', amount = 0 }: DemoPaymentQrProps) {
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [error, setError] = useState(false)

  useEffect(() => {
    let active = true
    const payload = `RALLY7 DEMO PAYMENT | Ref: ${reference} | Amount: PHP ${amount.toLocaleString('en-PH')}`
    void QRCode.toDataURL(payload, { width: 230, margin: 1 })
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl)
      })
      .catch(() => {
        if (active) setError(true)
      })
    return () => { active = false }
  }, [amount, reference])

  if (error) return <span className="availability-error" role="alert">Demo QR could not be generated.</span>
  if (!qrDataUrl) return <PickleballLoader variant="section" className="demo-payment-qr-loading" message="Loading demo QR…" />
  return <img className="demo-payment-qr-code" src={qrDataUrl} alt="Demo QR code. Scanning it does not make a payment." />
}