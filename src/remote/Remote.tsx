import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Maximize, MonitorPlay, Square } from 'lucide-react'
import { Brand, Spinner } from '../ui/Shared'
import { joinClicker, type RemoteScreen, type RemoteStatus } from './link'
import { rows } from '../session/model'
import './remote.css'

export default function Remote({ code }: { code: string }) {
  const phone = useRef<ReturnType<typeof joinClicker> | null>(null)
  const [status, setStatus] = useState<RemoteStatus>('connecting')
  const [screen, setScreen] = useState<RemoteScreen>('calibrate')
  useEffect(() => {
    // Avoid retaining a pairing token in a shared address bar or browser history.
    history.replaceState(null, '', location.pathname)
    function stop() {
      phone.current?.close()
      setStatus('disconnected')
    }
    const start = window.setTimeout(() => {
      phone.current = joinClicker(code, { onStatus: setStatus, onScreen: setScreen })
    }, 0)
    window.addEventListener('pagehide', stop)
    return () => {
      clearTimeout(start)
      window.removeEventListener('pagehide', stop)
      phone.current?.close()
    }
  }, [code])
  const connected = status === 'connected'
  return (
    <div className="remote">
      <header>
        <Brand />
        {connected && <button type="button" className="btn outline" onClick={() => {
          phone.current?.close(); setStatus('disconnected')
        }}>Disconnect</button>}
      </header>
      <main aria-live="polite">
        {!connected ? status === 'connecting' ? <Spinner label="Connecting to the screen…" /> :
          <>
            <h1>{status === 'error' ? 'Couldn’t connect' : 'Phone disconnected'}</h1>
            <p>Choose Pair phone on the big screen and scan a fresh code. Try the same Wi-Fi on both devices.</p>
            <a className="btn outline" href={location.pathname}>Go to LastRow</a>
          </>
          : screen === 'calibrate' ? <>
            <h1>Look at the big screen.</h1>
            <p>Tap the number of the smallest line you can read comfortably.</p>
            <div className="remote-rows">
              {rows.map((_, index) => (
                <button type="button" key={index} onClick={() => phone.current?.send({ type: 'size', index })}>{index + 1}</button>
              ))}
            </div>
          </> : screen === 'review' ? <>
            <h1>Ready to present?</h1>
            <p>Check the close-ups on the big screen. When you’re ready, start from the current slide.</p>
            <button type="button" className="btn primary large" onClick={() => phone.current?.send({ type: 'present' })}>
              <MonitorPlay size={22} />Present
            </button>
          </> : <>
            <h1>Slide controls</h1>
            <div className="remote-keys">
              <button type="button" className="btn primary" onClick={() => phone.current?.send({ type: 'next' })}>Next <ArrowRight /></button>
              <button type="button" className="btn outline" onClick={() => phone.current?.send({ type: 'back' })}><ArrowLeft />Back</button>
              <button type="button" className="btn outline" onClick={() => phone.current?.send({ type: 'overview' })}><Maximize />Full slide</button>
            </div>
            <button type="button" className="btn danger" onClick={() => phone.current?.send({ type: 'exit' })}>
              <Square size={16} />End presentation
            </button>
          </>}
      </main>
    </div>
  )
}
