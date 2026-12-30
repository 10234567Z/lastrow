import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight, BookOpen, Download, Eye, FileText, LockKeyhole, Play, Presentation, Upload,
} from 'lucide-react'
import { Brand, dialogFocus, Modal } from '../ui/Shared'
import { Offline } from '../offline/Offline'
import { recoverWebMSeeks } from './seek'
import classroom from '/classroom.svg'
import './home.css'

export const lessonUrl = `${import.meta.env.BASE_URL}shortest-paths.pdf`

function Guide() {
  return (
    <ol className="guide-steps">
      <li><b>Open a PDF on the screen you’ll use.</b><p>For PowerPoint or Google Slides, save a copy as a PDF first.</p></li>
      <li><b>Choose a line from the back row.</b><p>Pick the smallest line you can read easily on the big screen. To choose by phone, click Pair phone, scan the QR code and tap the line number.</p></li>
      <li><b>Check the close-ups.</b><p>Click a numbered box to preview it. Change Reading size to get new views, or draw a box on a scan.</p></li>
      <li><b>Press Present.</b><p>Tap Next or Back on your phone, or use the arrow keys. Press Esc to return. Choose Save PDF to share the slides and close-ups.</p></li>
    </ol>
  )
}

const recordings = {
  watch: { name: 'walkthrough', title: 'See LastRow in action', label: 'Quick tour', duration: '0:58' },
  demo: { name: 'demo', title: 'LastRow in the classroom', label: 'Full demo', duration: '2:53' },
}
type Recording = keyof typeof recordings

function recordingUrl(file: string) {
  return `${import.meta.env.BASE_URL}${file}?v=2`
}

function linkedRecording() {
  return location.hash === '#demo' ? 'demo' : location.hash === '#watch' ? 'watch' : null
}

function Walkthrough({ recording, autoPlay }: { recording: Recording; autoPlay: boolean }) {
  const player = useRef<HTMLVideoElement>(null)
  const [preview, setPreview] = useState(!autoPlay)
  const [format, setFormat] = useState<'mp4' | 'webm' | null>(() =>
    document.createElement('video').canPlayType('video/mp4; codecs="avc1.640028, mp4a.40.2"') ? 'mp4' : 'webm',
  )
  useEffect(() => {
    if (format === 'webm' && !preview && player.current) return recoverWebMSeeks(player.current)
  }, [format, preview])
  const { name, label, duration } = recordings[recording]
  if (!format) return <><p role="status">The recording couldn’t load. Here are the steps:</p><Guide /></>
  return (
    <div className="recording">
      <video
        aria-label={`LastRow: ${label} with on-screen instructions`} ref={player}
        controls={!preview} playsInline autoPlay={!preview} preload="metadata"
        poster={preview ? recordingUrl('lesson.webp') : undefined}
        onError={() => setFormat(format === 'mp4' ? 'webm' : null)}
        src={recordingUrl(`${name}.${format}`)}
      >
        <track kind="captions" src={recordingUrl(`${name}.vtt`)} srcLang="en" label="English" />
      </video>
      {preview && <button type="button" className="play-cover" aria-label={`Play · ${duration}`} ref={dialogFocus} onClick={() => {
        setPreview(false)
        const video = player.current!
        void video.play().then(() => video.focus()).catch(() => { /* Native controls remain available. */ })
      }}>
        <span>
          <Play size={18} fill="currentColor" />
          <span className="play-label">Play ·</span>
          <span className="play-time">{duration}</span>
        </span>
      </button>}
    </div>
  )
}

export function Home({ onOpen, onLesson }: { onOpen: () => void; onLesson: () => void }) {
  const [dialog, setDialog] = useState<'guide' | 'privacy' | Recording | null>(linkedRecording)
  const [autoPlay, setAutoPlay] = useState(false)
  const other = dialog === 'watch' ? 'demo' : 'watch'
  useEffect(() => {
    function followLink() {
      setAutoPlay(false)
      setDialog(linkedRecording())
      if (location.hash === '#lesson') {
        history.replaceState(null, '', location.pathname + location.search)
        onLesson()
      }
    }
    // React checks effects by remounting in development. Start only one fetch.
    const initial = location.hash === '#lesson' ? window.setTimeout(followLink, 0) : undefined
    window.addEventListener('hashchange', followLink)
    return () => {
      clearTimeout(initial)
      window.removeEventListener('hashchange', followLink)
    }
  }, [onLesson])
  function watch(recording: Recording) {
    history.replaceState(null, '', `#${recording}`)
    setAutoPlay(true)
    setDialog(recording)
  }
  function closeDialog() {
    if (linkedRecording()) history.replaceState(null, '', location.pathname + location.search)
    setDialog(null)
  }
  function tryLesson() {
    closeDialog()
    onLesson()
  }
  const steps = [
    { icon: FileText, title: 'Open your PDF', text: <>
      <span className="lesson-prompt">No slides handy? <button type="button" onClick={onLesson}>Try a lesson</button></span>
      <span className="pdf-tip">Save your slides as a PDF first.</span>
    </> },
    { icon: Eye, title: 'Check the size', text: 'Pick a line the back row can read.' },
    { icon: Presentation, title: 'Start presenting', text: 'Step through automatic close-ups.' },
  ]
  return (
    <div className="home">
      <header className="home-header">
        <Brand />
        <nav aria-label="Get started">
          <button type="button" className="btn guide-button" onClick={() => setDialog('guide')} aria-label="How it works">
            <BookOpen size={19} /><span>How it works</span>
          </button>
          <button type="button" className="btn watch-button" onClick={() => watch('watch')}>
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
              <button type="button" className="btn outline try-lesson" onClick={onLesson}>Try a lesson</button>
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
        <div className="modal-actions">
          <button type="button" className="btn outline" onClick={tryLesson}>Try the lesson</button>
          <button type="button" className="btn primary" onClick={() => { closeDialog(); onOpen() }}>Open a PDF</button>
        </div>
      </Modal>}
      {(dialog === 'watch' || dialog === 'demo') && <Modal title={recordings[dialog].title} className="watch-modal" onClose={closeDialog}>
        <Walkthrough recording={dialog} autoPlay={autoPlay} key={dialog} />
        <div className="modal-actions">
          <button type="button" className="btn" onClick={() => watch(other)}>
            <Play size={15} />{recordings[other].label} · {recordings[other].duration}
          </button>
          <div className="lesson-actions">
            <button type="button" className="btn outline" onClick={tryLesson}>Try this lesson</button>
            <a className="btn outline" href={lessonUrl} download="shortest-paths.pdf" aria-label="Download exercise PDF"
              title="Download the two slides from the video"><Download size={17} /></a>
          </div>
          <button type="button" className="btn primary" onClick={() => { closeDialog(); onOpen() }}>Open a PDF</button>
        </div>
      </Modal>}
      {dialog === 'privacy' && <Modal title="Your PDF stays here" onClose={closeDialog}>
        <div className="privacy-copy">
          <p>LastRow reads and draws your slides in this browser. It never uploads your PDF or saves it to an account. Closing the tab discards the session.</p>
          <p>Phone pairing is optional. PeerJS helps the browsers find each other using random IDs. Cloudflare helps them discover their network addresses. The encrypted connection carries a pairing code, button presses and the current mode. Your slides stay on this device.</p>
          <p>If you save a PDF, it goes to your downloads.</p>
        </div>
      </Modal>}
    </div>
  )
}
