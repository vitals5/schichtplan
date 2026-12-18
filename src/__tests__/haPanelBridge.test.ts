// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { ANDROID_APP_UA_TOKEN, isStandaloneAndroidApp } from '../services/haPanelBridge'

const originalUserAgentDescriptor = Object.getOwnPropertyDescriptor(
  window.navigator,
  'userAgent',
)

function setMockUserAgent(value: string) {
  Object.defineProperty(window.navigator, 'userAgent', {
    configurable: true,
    value,
  })
}

describe('isStandaloneAndroidApp', () => {
  afterEach(() => {
    delete window.SchichtPlanNativeScroll
    if (originalUserAgentDescriptor) {
      Object.defineProperty(window.navigator, 'userAgent', originalUserAgentDescriptor)
    }
  })

  it('returns false for standard browser and Home Assistant Companion App user agents', () => {
    setMockUserAgent(
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
    )
    expect(isStandaloneAndroidApp()).toBe(false)

    setMockUserAgent(
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Home Assistant/2026.1.0-12345 Mobile Safari/537.36',
    )
    expect(isStandaloneAndroidApp()).toBe(false)
  })

  it('returns true when user agent includes the standalone Android app token', () => {
    setMockUserAgent(
      `Mozilla/5.0 (Linux; Android 15; SM-S928B) AppleWebKit/537.36 ${ANDROID_APP_UA_TOKEN}`,
    )
    expect(isStandaloneAndroidApp()).toBe(true)
  })

  it('returns true when SchichtPlanNativeScroll bridge is present', () => {
    setMockUserAgent(
      'Mozilla/5.0 (Linux; Android 15; SM-S928B) AppleWebKit/537.36 Mobile Safari/537.36',
    )
    window.SchichtPlanNativeScroll = { onScrollPositionChanged: () => undefined }
    expect(isStandaloneAndroidApp()).toBe(true)
  })
})
