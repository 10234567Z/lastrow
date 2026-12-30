import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Modal, Spinner } from '../ui/Shared'

const scope = new URL(import.meta.env.BASE_URL, location.href).href
const script = new URL('lastrow-worker.js', scope).href

async function registration() {
  const reg = await navigator.serviceWorker.getRegistration(scope)
  if (reg?.scope !== scope) return
  if ([reg.active, reg.waiting, reg.installing].some(worker => worker && worker.scriptURL !== script)) {
    throw new Error('Scope already in use')
  }
  return reg
}

async function check(worker: ServiceWorker) {
  if (worker.state !== 'activated') {
    await new Promise<void>((resolve, reject) => {
      function changed() {
        if (worker.state === 'activated') resolve()
        else if (worker.state === 'redundant') reject()
        else return
        worker.removeEventListener('statechange', changed)
      }
      worker.addEventListener('statechange', changed)
      changed()
    })
  }
  // Storage may have been cleared since activation.
  return new Promise<boolean>((resolve, reject) => {
    const channel = new MessageChannel()
    const timeout = setTimeout(() => { channel.port1.close(); reject() }, 10000)
    channel.port1.onmessage = event => {
      clearTimeout(timeout)
      channel.port1.close()
      resolve(event.data === true)
    }
    worker.postMessage('lastrow-status', [channel.port2])
  })
}

type Status = 'checking' | 'available' | 'downloading' | 'ready' | 'removing' | 'removed' | 'failed' | 'incomplete' | 'unavailable'

export function Offline() {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<Status>('checking')
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !('caches' in window)) return null

  async function manage(action: 'check' | 'download' | 'remove') {
    setOpen(true)
    setStatus(action === 'remove' ? 'removing' : action === 'download' ? 'downloading' : 'checking')
    try {
      let reg = await registration()
      if (action === 'remove') {
        if (reg?.installing) throw new Error('Update in progress')
        await reg?.unregister()
        const names = await caches.keys()
        const prefix = `lastrow:${encodeURIComponent(scope)}:`
        await Promise.all(names.filter(name => name.startsWith(prefix)).map(name => caches.delete(name)))
        setStatus('removed')
        return
      }
      if (action === 'download' && !reg) {
        reg = await navigator.serviceWorker.register(script, { scope, updateViaCache: 'none' })
      }
      const worker = reg?.active ?? reg?.waiting ?? reg?.installing
      if (!worker) {
        setStatus(action === 'check' ? 'available' : 'failed')
        return
      }
      setStatus(await check(worker) ? 'ready' : 'incomplete')
    } catch {
      setStatus(action === 'check' ? 'unavailable' : action === 'download' ? 'failed' : 'incomplete')
    }
  }

  const busy = status === 'downloading' || status === 'removing'
  const remove = status === 'ready' || status === 'incomplete'
  return <>
    <button type="button" onClick={() => busy ? setOpen(true) : void manage('check')}>Use offline</button>
    {open && createPortal(
      <Modal title="Use LastRow offline" onClose={() => setOpen(false)}>
        <div className="privacy-copy">
          <p>Save the app in this browser to open, edit, present and export slides without internet. Your PDFs aren’t stored.</p>
          <p>Phone pairing, videos and the example lesson need a connection.</p>
          {status === 'checking' && <Spinner label="Checking offline files…" />}
          {status === 'downloading' && <Spinner label="Downloading app files…" />}
          {status === 'removing' && <Spinner label="Removing app files…" />}
          {status === 'ready' && <strong role="status">Ready offline. Reopen this page in this browser.</strong>}
          {status === 'removed' && <strong role="status">Offline files removed.</strong>}
          {status === 'failed' && <p role="alert">Download failed. Check your connection and available storage, then try again.</p>}
          {status === 'incomplete' && <p role="alert">Couldn’t verify offline files. Remove them and download again.</p>}
          {status === 'unavailable' && <p role="alert">Offline storage is unavailable. Check your browser settings and try again.</p>}
        </div>
        {!busy && status !== 'checking' && status !== 'unavailable' && <div className="modal-actions">
          <button type="button" className={remove ? 'btn' : 'btn primary'} onClick={() => void manage(remove ? 'remove' : 'download')}>
            {remove ? 'Remove offline files' : 'Download app'}
          </button>
        </div>}
      </Modal>, document.body)}
  </>
}
