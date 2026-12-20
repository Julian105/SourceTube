import { describe, expect, it } from 'vitest'
import { connectionState } from '../../src/renderer/src/connectionState'

const state = (mode: string, up: boolean, blocked = false): unknown[] => {
  const { kind, text, filled } = connectionState({ mode, up, blocked, message: null } as never)
  return [kind, text, filled]
}

describe('shield in the side bar', () => {
  it('is filled while a VPN, Tor or a proxy is connected', () => {
    for (const mode of ['vpn', 'proxy']) expect(state(mode, true)).toEqual(['up', 'Connected', true])
  })
  it('has its own colour for Tor, but only while it is connected', () => {
    expect(state('tor', true)).toEqual(['tor', 'Connected', true])
    expect(state('tor', false, true)).toEqual(['down', 'Blocked', false])
  })
  it('is never filled without protection', () => {
    expect(state('direct', true)).toEqual(['plain', 'No VPN or Tor', false])
    expect(state('vpn', false)).toEqual(['down', 'Down, using direct', false])
    expect(state('vpn', false, true)).toEqual(['down', 'Blocked', false])
    expect(state('vpn', true, true)).toEqual(['down', 'Blocked', false])
  })
})
