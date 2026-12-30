import { useState } from 'react'
import {
  ArrowUpRight, BookOpen, Eye, FileText, LockKeyhole, Play, Presentation, Upload,
} from 'lucide-react'
import { Brand, Modal } from '../ui/Shared'
import { Offline } from '../offline/Offline'
import classroom from '/classroom.svg'
import './home.css'

const steps = [
  { icon: FileText, title: 'Open your PDF', text: 'Use slides you already have.' },
  { icon: Eye, title: 'Check the size', text: 'Pick a line the back row can read.' },
  { icon: Presentation, title: 'Start presenting', text: 'Step through automatic close-ups.' },
]

function Guide() {
  return (
    <ol className="guide-steps">
      <li><b>Open a PDF on the screen you’ll use.</b><p>For PowerPoint or Google Slides, save a copy as a PDF first.</p></li>
      <li><b>Ask someone at the back.</b><p>Choose the smallest line they can read easily. You can also pair a phone and pick from your seat.</p></li>
      <li><b>Check the close-ups.</b><p>Click a numbered box to preview it. Draw your own for a picture, a scan or a detail you want to explain.</p></li>
      <li><b>Press Present.</b><p>Use the right arrow for the next view, left to go back and Esc to finish. You can also save the views as a PDF.</p></li>
    </ol>
  )
}

function Walkthrough() {
  const [format, setFormat] = useState<'mp4' | 'webm' | null>(() =>
    document.createElement('video').canPlayType('video/mp4; codecs="avc1.640028, mp4a.40.2"') ? 'mp4' : 'webm',
  )
  if (!format) return <><p role="status">The recording couldn’t load. Here are the steps:</p><Guide /></>
  return (
    <video
      aria-label="LastRow walkthrough with on-screen instructions" controls playsInline
      autoPlay={location.hash !== '#watch'} preload="metadata"
      onError={() => setFormat(format === 'mp4' ? 'webm' : null)}
      src={`${import.meta.env.BASE_URL}walkthrough.${format}`}
    >
      <track kind="captions" src={`${import.meta.env.BASE_URL}walkthrough.vtt`} srcLang="en" label="English" />
    </video>
  )
}

export function Home({ onOpen }: { onOpen: () => void }) {
  const [dialog, setDialog] = useState<'guide' | 'watch' | 'privacy' | null>(
    () => location.hash === '#watch' ? 'watch' : null,
  )
  function closeDialog() {
    if (location.hash === '#watch') history.replaceState(null, '', location.pathname + location.search)
    setDialog(null)
  }
  return (
    <div className="home">
      <header className="home-header">
        <Brand />
        <nav aria-label="Get started">
          <button type="button" className="btn guide-button" onClick={() => setDialog('guide')} aria-label="How it works">
            <BookOpen size={19} /><span>How it works</span>
          </button>
          <button type="button" className="btn watch-button" onClick={() => setDialog('watch')}>
            <span><Play size={12} fill="currentColor" /></span>Watch demo
          </button>
        </nav>
      </header>
      <main className="home-main">
        <section className="hero" aria-labelledby="headline">
          <div className="hero-copy">
            <h1 id="headline">Clear slides,<br />from <span>every seat.<svg aria-hidden="true" viewBox="0 0 392 32" preserveAspectRatio="none">
              <path d="M4 24Q165-8 385 13 207 3 66 26" fill="#f6c453" stroke="#f6c453" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
            </svg></span></h1>
            <p>LastRow finds the small print in your PDF and turns it into close-ups the back row can follow.</p>
            <div className="home-open">
              <button type="button" className="btn primary" onClick={onOpen}><Upload size={22} />Open a PDF</button>
              <span className="drop-hint">or drop it here
                <svg aria-hidden="true" viewBox="0 0 69 24" fill="none">
                  <path d="M66 3C52 23 17 22 3 8m2 9L2 7l11 1" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.9" />
                </svg>
              </span>
            </div>
            <button type="button" className="privacy" onClick={() => setDialog('privacy')}>
              <LockKeyhole size={15} aria-hidden="true" />Your PDF stays on your device.
            </button>
          </div>
          <img className="classroom" src={classroom} width="690" height="570" fetchPriority="high" alt="Students watching large letters through a magnifying glass on a chalkboard." draggable={false} />
        </section>
        <ol className="steps" aria-label="Three steps to present">
          {steps.map(({ icon: Icon, title, text }) =>
            <li key={title}>
              <span className="step-icon"><Icon size={26} strokeWidth={1.8} aria-hidden="true" /></span>
              <div><h2>{title}</h2><p>{text}</p></div>
            </li>,
          )}
        </ol>
      </main>
      <footer className="home-footer">
        <Offline />
        <a href="https://github.com/10234567Z/lastrow" target="_blank" rel="noreferrer">GitHub <ArrowUpRight size={14} /></a>
        <button type="button" onClick={() => setDialog('privacy')}>Privacy</button>
      </footer>
      {dialog === 'guide' && <Modal title="How it works" onClose={closeDialog}>
        <Guide />
        <div className="modal-actions"><button type="button" className="btn primary" onClick={() => { closeDialog(); onOpen() }}>Open a PDF</button></div>
      </Modal>}
      {dialog === 'watch' && <Modal title="See LastRow in action" className="watch-modal" onClose={closeDialog}>
        <Walkthrough />
        <div className="modal-actions">
          <button type="button" className="btn" onClick={() => setDialog('guide')}>Read the steps</button>
          <button type="button" className="btn primary" onClick={() => { closeDialog(); onOpen() }}>Open a PDF</button>
        </div>
      </Modal>}
      {dialog === 'privacy' && <Modal title="Your PDF stays here" onClose={closeDialog}>
        <div className="privacy-copy">
          <p>LastRow reads and draws your slides in this browser. It never uploads your PDF or saves it to an account. Closing the tab discards the session.</p>
          <p>Phone pairing is optional. PeerJS connects the two browsers using network information and random IDs. The connection carries button presses and the current mode. Your slides stay on this device.</p>
          <p>If you save a PDF, it goes to your downloads.</p>
        </div>
      </Modal>}
    </div>
  )
}
