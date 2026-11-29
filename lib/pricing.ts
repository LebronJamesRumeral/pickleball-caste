import { business } from './mock-data'
export type PricingInput = { typeId: string; hours: number; paddles: number; balls: number }
export function calculateTotal({ typeId, hours, paddles, balls }: PricingInput) {
  const court = business.bookingTypes.find((type) => type.id === typeId)?.price ?? 0
  const courtFee = court * hours
  const paddleFee = business.paddlePrice * paddles * hours
  const ballFee = business.ballPrice * balls
  return { courtFee, paddleFee, ballFee, total: courtFee + paddleFee + ballFee }
}
