export interface AnalyticsPort {
  track(event: string, properties?: Record<string, unknown>): void
}

export const noopAnalyticsAdapter: AnalyticsPort = {
  track() {},
}
