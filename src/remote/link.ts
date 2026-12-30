import { Peer, util, type DataConnection } from 'peerjs'

export type RemoteCommand =
  | { type: 'size'; index: number }
  | { type: 'next' }
  | { type: 'back' }
  | { type: 'overview' }
  | { type: 'present' }
  | { type: 'exit' }
export type RemoteStatus = 'connecting' | 'waiting' | 'connected' | 'disconnected' | 'error'
export type RemoteScreen = 'calibrate' | 'review' | 'present'

type Status = { onStatus: (s: RemoteStatus) => void }
type Host = Status & { onCode: (code: string) => void; onCommand: (c: RemoteCommand) => void }
type Phone = Status & { onScreen: (screen: RemoteScreen) => void }

function token() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
}

function isScreen(value: unknown): value is RemoteScreen {
  return value === 'calibrate' || value === 'review' || value === 'present'
}

function parseCommand(value: unknown): RemoteCommand | undefined {
  switch (value) {
    case 'next':
    case 'back':
    case 'overview':
    case 'present':
    case 'exit':
      return { type: value }
    default:
      if (typeof value === 'string' && /^size:[0-5]$/.test(value)) {
        return { type: 'size', index: Number(value[5]) }
      }
  }
}

function link(callbacks: Host | Phone, code?: string) {
  let peer: Peer | undefined
  let channel: DataConnection | undefined
  let timer: ReturnType<typeof setTimeout>
  let screen: RemoteScreen = 'calibrate'
  let connected = false
  let closed = false

  function close(status?: RemoteStatus) {
    if (closed) return
    closed = true
    clearTimeout(timer)
    peer?.destroy()
    if (status) callbacks.onStatus(status)
  }

  function lost() {
    close(connected ? 'disconnected' : 'error')
  }

  function deadline(ms: number) {
    clearTimeout(timer)
    timer = setTimeout(lost, ms)
  }

  function write(message: string) {
    if (closed || !channel?.open) return
    try {
      void channel.send(message)?.catch(lost)
    } catch {
      lost()
    }
  }

  function attach(connection: DataConnection, secret: string) {
    if (closed || channel || connection.serialization !== 'raw') {
      connection.close()
      return
    }
    channel = connection
    deadline(20_000)
    connection.on('close', lost)
    connection.on('error', lost)
    connection.on('iceStateChanged', state => {
      if (connected && state === 'disconnected') deadline(10_000)
      if (connected && (state === 'connected' || state === 'completed')) clearTimeout(timer)
    })
    // Only send the bearer secret over DTLS, never via PeerJS connection metadata.
    connection.on('open', () => {
      if ('onScreen' in callbacks) write(secret)
    })
    connection.on('data', value => {
      if (closed || !connection.open) return
      if (!connected) {
        if ('onCode' in callbacks) {
          if (value !== secret) return lost()
          write(screen)
        } else if (!isScreen(value)) return lost()
        if (closed) return
        connected = true
        clearTimeout(timer)
        // The encrypted data channel can continue without cloud signaling.
        peer?.disconnect()
        callbacks.onStatus('connected')
        if (!closed && 'onScreen' in callbacks && isScreen(value)) callbacks.onScreen(value)
        return
      }
      if ('onCommand' in callbacks) {
        const command = parseCommand(value)
        if (command) callbacks.onCommand(command)
      } else if (isScreen(value)) callbacks.onScreen(value)
    })
  }

  callbacks.onStatus('connecting')
  try {
    if (code !== undefined && !/^[a-f0-9]{32}\.[a-f0-9]{32}$/.test(code)) throw new Error('Invalid code')
    const [id, secret] = code === undefined ? [token(), token()] : code.split('.')
    // Keep PeerJS's public relays, omitting the third-party STUN service.
    const iceServers = util.defaultConfig.iceServers.filter(server =>
      [server.urls].flat().every(url => url.endsWith('.turn.peerjs.com:3478')),
    )
    const local = new Peer(code === undefined ? id : token(), { secure: true, config: { iceServers } })
    peer = local
    deadline(20_000)
    local.on('error', lost)
    local.on('close', lost)
    local.on('disconnected', () => {
      if (!connected) lost()
    })
    local.on('call', call => call.close())
    local.on('connection', connection => {
      if ('onCode' in callbacks) attach(connection, secret)
      else connection.close()
    })
    local.on('open', () => {
      if (closed) return
      if ('onCode' in callbacks) {
        deadline(180_000)
        callbacks.onStatus('waiting')
        callbacks.onCode(`${id}.${secret}`)
      } else {
        try {
          attach(local.connect(id, { serialization: 'raw', reliable: true }), secret)
        } catch {
          lost()
        }
      }
    })
  } catch {
    lost()
  }

  return {
    close: () => close(),
    sendScreen(value: RemoteScreen) {
      if (!isScreen(value)) return
      screen = value
      if (connected) write(screen)
    },
    send(command: RemoteCommand) {
      if (!connected) return
      if (command.type === 'size' && !Number.isInteger(command.index)) return
      const message = command.type === 'size' ? `size:${command.index}` : command.type
      if (parseCommand(message)) write(message)
    },
  }
}

export function hostClicker(callbacks: Host) {
  const { close, sendScreen } = link(callbacks)
  return { close, sendScreen }
}

export function joinClicker(code: string, callbacks: Phone) {
  const { close, send } = link(callbacks, code)
  return { close, send }
}
