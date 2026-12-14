import { ApiError } from './domain'
export type Channel = 'inApp' | 'mockSms' | 'mockWhatsApp'
export interface DeliveryProvider {
  record(): Promise<'delivered' | 'simulatedDelivery'>
}
const mockProvider: DeliveryProvider = {
  async record() {
    return 'simulatedDelivery'
  },
}
const providers: Record<Channel, DeliveryProvider> = {
  inApp: {
    async record() {
      return 'delivered'
    },
  },
  mockSms: mockProvider,
  mockWhatsApp: mockProvider,
}
export function channel(value: unknown): Channel {
  if (typeof value !== 'string' || !Object.hasOwn(providers, value))
    throw new ApiError(400, 'invalid')
  return value as Channel
}
export const delivery = (selected: Channel) => providers[selected].record()
