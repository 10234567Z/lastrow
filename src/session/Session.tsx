import { useEffect, useMemo, useState } from 'react'
import type { SlideDeck } from '../engine/pdf'
import type { PageInfo, PagePlan, PlanOptions, Rect } from '../engine/types'
import type { RemoteCommand } from '../remote/link'
import { usePhone } from '../remote/Phone'
import { Modal, Spinner, useViewport } from '../ui/Shared'
import { advance, currentView, defaultRow, first, planFor, planOptions, type Edits } from './model'
import { SizeCheck } from './SizeCheck'
import { Review } from './Review'
import { Presenter } from './Presenter'
import { Save } from './Save'

interface SessionProps {
  deck: SlideDeck
  filename: string
  onClose: () => void
}

export interface ActiveSlide {
  page: PageInfo
  plan: PagePlan
  view: number
}

type Mode =
  | { screen: 'calibrate' | 'review' }
  | { screen: 'present'; options: PlanOptions }

function usePage(deck: SlideDeck, number: number) {
  const [page, setPage] = useState<PageInfo>()
  const [failure, setFailure] = useState<number>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    deck.getPage(number).then(
      info => { if (current) { setPage(info); setFailure(undefined) } },
      () => { if (current) setFailure(number) },
    )
    return () => { current = false }
  }, [deck, number, attempt])
  return {
    page: page?.pageNumber === number ? page : undefined,
    failed: failure === number,
    retry() { setFailure(undefined); setAttempt(a => a + 1) },
  }
}

export default function Session({ deck, filename, onClose }: SessionProps) {
  const size = useViewport()
  const [mode, setMode] = useState<Mode>({ screen: 'calibrate' })
  const { screen } = mode
  const [choice, setChoice] = useState<number | null>(null)
  const [cursor, setCursor] = useState(first)
  const [ended, setEnded] = useState(false)
  const [edits, setEdits] = useState<Edits>(() => new Map())
  const [modal, setModal] = useState<'close' | 'export' | null>(null)
  const [notice, setNotice] = useState('')
  const { page, failed, retry } = usePage(deck, cursor.page)
  // Going fullscreen can change the viewport. Fit the reviewed views to the
  // new space without silently adding, replacing or skipping any of them.
  const reviewOptions = useMemo(() => planOptions(size, choice ?? defaultRow), [size, choice])
  const options = mode.screen === 'present' ? mode.options : reviewOptions
  const plan = useMemo(() => page && planFor(page, options, edits), [page, options, edits])
  const active = page && plan ? { page, plan, view: currentView(cursor, plan.frames.length) } : undefined

  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(''), 2800)
    return () => clearTimeout(timeout)
  }, [notice])
  useEffect(() => {
    if (!edits.size) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [edits])

  function showPage(number: number, view = 0) {
    if (number < 1 || number > deck.pageCount) return
    setEnded(false)
    setCursor({ page: number, view })
  }
  function move(direction: 1 | -1) {
    if (ended) {
      if (direction === -1) setEnded(false)
      else exit()
      return
    }
    if (!active) {
      if (failed) showPage(cursor.page + direction)
      return
    }
    const next = advance(cursor, active.plan.frames.length, deck.pageCount, direction)
    if (next) setCursor(next)
    else if (screen === 'present') setEnded(true)
  }
  function choose(index: number) {
    setChoice(index)
    showPage(cursor.page)
    setMode({ screen: 'review' })
  }
  function start(fullscreen: boolean) {
    if (!active) return
    setNotice('')
    // Browsers only allow fullscreen following a gesture on this device.
    if (fullscreen && document.fullscreenEnabled && !document.fullscreenElement) {
      void document.documentElement.requestFullscreen().catch(() => {
        setNotice('Presenting in this tab. Full screen is unavailable.')
      })
    }
    showPage(cursor.page)
    setMode({ screen: 'present', options })
  }
  function exit() {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    setEnded(false)
    setMode({ screen: 'review' })
  }
  function handlePhone(input: RemoteCommand) {
    if (screen === 'calibrate' && input.type === 'size') choose(input.index)
    if (screen === 'review' && input.type === 'present') start(false)
    if (screen !== 'present') return
    if (input.type === 'exit') exit()
    if (input.type === 'next') move(1)
    if (input.type === 'back') move(-1)
    if (input.type === 'overview') showPage(cursor.page)
  }
  const phone = usePhone(screen, handlePhone, setNotice)
  function edit(rects: Rect[] | null, view = 0) {
    const next = new Map(edits)
    if (rects) next.set(cursor.page, rects)
    else next.delete(cursor.page)
    setEdits(next)
    showPage(cursor.page, view)
  }
  function leave() {
    if (edits.size) setModal('close')
    else closeDocument()
  }
  function closeDocument() {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    onClose()
  }
  const pending = failed
    ? <div className="page-error" role="alert">Couldn’t read slide {cursor.page}. <button type="button" className="btn outline" onClick={retry}>Try again</button></div>
    : <Spinner label={`Opening slide ${cursor.page}…`} />
  return (
    <>
      {screen === 'calibrate' ? <SizeCheck
        size={size} choice={choice} phone={phone.control} choose={choose} notify={setNotice}
        back={() => choice === null ? leave() : setMode({ screen: 'review' })}
      /> : screen === 'review' ? <Review
        deck={deck} filename={filename} phone={phone.control} onClose={leave} onSave={() => setModal('export')}
        onPresent={() => start(true)} onSize={() => setMode({ screen: 'calibrate' })} choice={choice ?? defaultRow}
        active={active} pending={pending} aspect={options.aspect} number={cursor.page}
        showPage={showPage} move={move} custom={edits.has(cursor.page)} edit={edit} notify={setNotice}
      /> : <Presenter
        active={active} size={size} deck={deck} number={cursor.page} pending={pending}
        move={move} showPage={showPage} exit={exit} ended={ended}
        phone={phone.control} notify={setNotice}
      />}
      {phone.dialog}
      {modal === 'export' && <Save
        filename={filename} deck={deck} options={options} edits={edits} close={() => setModal(null)}
      />}
      {modal === 'close' && <Modal title="Close this PDF?" onClose={() => setModal(null)}>
        <p>Your custom close-ups will be discarded. Save a presentation PDF first to keep a copy.</p>
        <div className="modal-actions">
          <button type="button" className="btn outline" onClick={() => setModal(null)}>Keep editing</button>
          <button type="button" className="btn danger" onClick={closeDocument}>Close PDF</button>
        </div>
      </Modal>}
      {notice && <div role="status" className="toast" key={notice}>{notice}</div>}
    </>
  )
}
