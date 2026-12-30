import { useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Maximize, Minimize, RefreshCw } from 'lucide-react'
import { type PhoneControl, PhoneButton } from '../remote/Phone'
import { useFullscreen, useKeypress } from '../ui/Shared'
import type { Size } from '../engine/types'
import { defaultRow, planOptions, rows } from './model'
import './size-check.css'

function chart() {
  const letters = '23456789ABCDEFGHJKLMNPRSTUVWXYZ'
  return rows.map(() => {
    const line = new Set<string>()
    while (line.size < 5) line.add(letters[Math.floor(Math.random() * letters.length)])
    return [...line].join('')
  })
}

interface Props {
  size: Size
  choice: number | null
  phone: PhoneControl
  choose: (index: number) => void
  back: () => void
  notify: (message: string) => void
}

export function SizeCheck({ choice, size, phone, choose, back, notify }: Props) {
  const [lines, setLines] = useState(chart)
  const { fullscreen, toggleFullscreen } = useFullscreen(notify)
  useKeypress((key, event) => {
    if (event.repeat) return
    if (/^[1-6]$/.test(key)) choose(Number(key) - 1)
    if (key.toLowerCase() === 'f' && document.fullscreenEnabled) void toggleFullscreen()
    if (key === 'Escape') back()
  })
  return (
    <div className="size-check">
      <header className="size-nav">
        <button type="button" className="btn" onClick={back}><ArrowLeft size={19} />Back</button>
        <div>
          {document.fullscreenEnabled && <button type="button" className="btn" title="Toggle full screen (F)"
            aria-label={fullscreen ? 'Exit full screen' : 'Full screen'} onClick={() => void toggleFullscreen()}>
            {fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
            <span className="desktop-only">{fullscreen ? 'Exit full screen' : 'Full screen'}</span>
          </button>}
          <PhoneButton phone={phone} />
        </div>
      </header>
      <main>
        <h1>What can the back row read?</h1>
        <p>Pick the smallest line that’s comfortable to read from the back of the room.</p>
        <div className="chart" aria-label="Choose a reading size">
          {lines.map((line, index) => (
            <button type="button" key={index} onClick={() => choose(index)} className="chart-line" aria-pressed={choice === index}>
              <span className="row-number"><span className="sr-only">Line </span>{index + 1}</span>
              <span className="optotypes" style={{ fontSize: size.height * planOptions(size, index).target }}>{line}</span>
              {choice === index ? <Check size={21} /> : <ArrowRight size={20} />}
            </button>
          ))}
        </div>
        <div className="size-actions">
          <button type="button" className="btn" onClick={() => setLines(chart())}><RefreshCw size={16} />Shuffle</button>
          <button type="button" className="btn" onClick={() => choose(defaultRow)}>Use default size <ArrowRight size={16} /></button>
        </div>
      </main>
    </div>
  )
}
