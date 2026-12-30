import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, Copy, Smartphone } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { Modal, Spinner } from '../ui/Shared'
import type { RemoteCommand, RemoteScreen, RemoteStatus, hostClicker } from './link'
import './remote.css'

export interface PhoneControl {
  open: () => void
  connected: boolean
}

export function usePhone(screen: RemoteScreen, command: (input: RemoteCommand) => void, notify: (s: string) => void) {
  const [status, setStatus] = useState<RemoteStatus>('disconnected')
  const [code, setCode] = useState('')
  const [visible, setVisible] = useState(false)
  const session = useRef<ReturnType<typeof hostClicker> | null>(null)
  const request = useRef(0)
  const current = useRef({ command, screen })
  useLayoutEffect(() => { current.current = { command, screen } })
  useEffect(() => { session.current?.sendScreen(screen) }, [screen])
  const disconnect = useCallback(() => {
    request.current++
    session.current?.close()
    session.current = null
  }, [])
  useEffect(() => {
    window.addEventListener('pagehide', disconnect)
    return () => { disconnect(); window.removeEventListener('pagehide', disconnect) }
  }, [disconnect])

  async function connect() {
    disconnect()
    const id = request.current
    setCode('')
    setStatus('connecting')
    try {
      const { hostClicker } = await import('./link')
      if (id !== request.current) return
      session.current = hostClicker({
        onStatus(update) {
          if (id !== request.current) return
          setStatus(update)
          if (update === 'connected') {
            setVisible(false)
            notify('Phone connected')
          } else if (update === 'disconnected') notify('Phone disconnected. You can keep using the keyboard.')
        },
        onCode: setCode,
        onCommand(input) {
          if (request.current === id && !document.querySelector('dialog[open]')) current.current.command(input)
        },
      })
      session.current.sendScreen(current.current.screen)
    } catch {
      if (id === request.current) setStatus('error')
    }
  }

  function stop() {
    disconnect()
    setCode('')
    setStatus('disconnected')
    setVisible(false)
  }
  const connected = status === 'connected'
  const control: PhoneControl = {
    connected,
    open() {
      setVisible(true)
      if (!connected) void connect()
    },
  }
  const dialog = visible && (
    <Modal title={connected ? 'Phone connected' : 'Use your phone'} onClose={() => connected ? setVisible(false) : stop()}>
      {connected ? <>
        <p>Your phone can choose a reading size and control the presentation.</p>
        <div className="modal-actions">
          <button type="button" className="btn danger" onClick={stop}>Disconnect</button>
          <button type="button" className="btn primary" onClick={() => setVisible(false)}>Done</button>
        </div>
      </> : status === 'waiting' && code ? <Invitation code={code} />
        : status === 'error' || status === 'disconnected' ? <>
          <p role="alert">Couldn’t pair a phone. Try a new code on the same Wi-Fi, or use the controls on this screen.</p>
          <div className="modal-actions">
            <button type="button" className="btn outline" onClick={stop}>Use this screen</button>
            <button type="button" className="btn primary" onClick={() => void connect()}>New code</button>
          </div>
        </> : <Spinner label="Getting a pairing code…" />}
    </Modal>
  )
  return { control, dialog }
}

export function PhoneButton({ phone }: { phone: PhoneControl }) {
  const label = phone.connected ? 'Phone connected' : 'Pair phone'
  return <button type="button" onClick={phone.open} title={label} aria-label={label} className={`btn phone-button ${phone.connected ? 'connected' : ''}`}>
    <Smartphone size={18} /><span className="desktop-only">{label}</span>
  </button>
}

function Invitation({ code }: { code: string }) {
  const url = new URL(location.pathname, location.origin)
  url.hash = `remote=${encodeURIComponent(code)}`
  const link = url.href
  const [copy, setCopy] = useState<'done' | 'failed'>()
  return (
    <div className="invitation">
      <p>Scan with your phone’s camera. The first phone to join can choose a line and move through the slides.</p>
      <QRCodeSVG value={link} level="M" size={218} fgColor="#09261e" marginSize={4} title="Scan to pair a phone" />
      {copy === 'failed' ? <input value={link} readOnly aria-label="Pairing link" onFocus={e => e.target.select()} /> :
        <button type="button" className="btn outline" onClick={async () => {
          try { await navigator.clipboard.writeText(link); setCopy('done') }
          catch { setCopy('failed') }
        }}>{copy === 'done' ? <><Check size={17} />Link copied</> : <><Copy size={17} />Copy pairing link</>}</button>}
      <p className="note">Code expires in 3 minutes. Use the same Wi-Fi with internet access. PeerJS and Cloudflare help you connect. Your PDF stays here.</p>
    </div>
  )
}
