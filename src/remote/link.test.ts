import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { hostClicker, joinClicker, type RemoteScreen } from './link'

class Channel extends EventEmitter {
  open = true
  serialization = 'raw'
  send = vi.fn()
  close = vi.fn()
}

const peers: FakePeer[] = []
class FakePeer extends EventEmitter {
  channel = new Channel()
  connect = vi.fn(() => this.channel)
  disconnect = vi.fn(() => this.emit('disconnected'))
  destroy = vi.fn(() => this.emit('close'))

  constructor(readonly id: string, readonly options: { secure: boolean; config: RTCConfiguration }) {
    super()
    peers.push(this)
  }
}

vi.mock('peerjs', () => ({
  get Peer() { return FakePeer },
}))

beforeEach(() => {
  vi.useFakeTimers()
  peers.length = 0
})
afterEach(() => {
  vi.useRealTimers()
})

function host() {
  const onStatus = vi.fn()
  const onCommand = vi.fn()
  const onCode = vi.fn()
  const session = hostClicker({ onStatus, onCode, onCommand })
  const [peer] = peers
  peer.emit('open')
  const code: string = onCode.mock.calls[0][0]
  return { session, peer, code, onStatus, onCommand }
}

it('rejects invalid invitations before contacting the service', () => {
  const onStatus = vi.fn()
  joinClicker('user-provided.invalid', { onStatus, onScreen: vi.fn() })
  expect(onStatus).toHaveBeenLastCalledWith('error')
  expect(peers).toHaveLength(0)
})

it('fails closed on an incorrect secret and ignores subsequent messages', () => {
  const { peer, onStatus, onCommand, code } = host()
  const channel = new Channel()
  peer.emit('connection', channel)
  channel.emit('data', 'next')
  channel.emit('data', code.split('.')[1])
  channel.emit('data', 'back')
  expect(channel.send).not.toHaveBeenCalled()
  expect(onCommand).not.toHaveBeenCalled()
  expect(onStatus).toHaveBeenLastCalledWith('error')
  expect(peer.destroy).toHaveBeenCalledOnce()
})

it('accepts one phone, sends only screen names and validates commands', () => {
  const { peer, code, session, onStatus, onCommand } = host()
  const [id, secret] = code.split('.')
  expect(id).toBe(peer.id)
  expect(secret).not.toBe(id)
  expect(code).toMatch(/^[a-f0-9]{32}\.[a-f0-9]{32}$/)
  const channel = new Channel()
  peer.emit('connection', channel)
  session.sendScreen('review')
  expect(channel.send).not.toHaveBeenCalled()
  channel.emit('data', secret)
  const another = new Channel()
  peer.emit('connection', another)
  expect(another.close).toHaveBeenCalledOnce()
  session.sendScreen('present')
  session.sendScreen('private' as RemoteScreen)
  expect(channel.send.mock.calls).toEqual([['review'], ['present']])
  for (const value of [null, {}, 'size:-1', 'size:6', 'size:2.5', 'unknown', 'size:0', 'size:5', 'next']) {
    channel.emit('data', value)
  }
  expect(onCommand.mock.calls).toEqual([[{ type: 'size', index: 0 }], [{ type: 'size', index: 5 }], [{ type: 'next' }]])
  channel.emit('close')
  session.close()
  expect(peer.destroy).toHaveBeenCalledOnce()
  expect(onStatus.mock.calls.flat()).toEqual(['connecting', 'waiting', 'connected', 'disconnected'])
})

it('keeps the secret off signaling and waits for a screen before sending commands', () => {
  const { code } = host()
  const [id, secret] = code.split('.')
  const onScreen = vi.fn()
  const phone = joinClicker(code, { onStatus: vi.fn(), onScreen })
  const peer = peers[1]
  for (const side of peers) {
    expect(side.options).toEqual({
      secure: true,
      config: { iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] },
    })
  }
  peer.emit('open')
  expect(peer.connect).toHaveBeenCalledWith(id, { serialization: 'raw', reliable: true })
  const { channel } = peer
  channel.emit('open')
  phone.send({ type: 'next' })
  expect(channel.send.mock.calls).toEqual([[secret]])
  channel.emit('data', 'calibrate')
  channel.emit('data', 'unknown')
  channel.emit('data', 'review')
  expect(onScreen.mock.calls.flat()).toEqual(['calibrate', 'review'])
  phone.send({ type: 'size', index: 1.5 })
  phone.send({ type: 'size', index: 3 })
  phone.send({ type: 'present' })
  phone.close()
  phone.send({ type: 'next' })
  expect(channel.send.mock.calls).toEqual([[secret], ['size:3'], ['present']])
})

it('expires unused codes and stalled authentication', () => {
  const first = host()
  vi.advanceTimersByTime(180_000)
  expect(first.onStatus).toHaveBeenLastCalledWith('error')
  expect(first.peer.destroy).toHaveBeenCalledOnce()
  peers.length = 0
  const second = host()
  second.peer.emit('connection', new Channel())
  vi.advanceTimersByTime(20_000)
  expect(second.peer.destroy).toHaveBeenCalledOnce()
})
