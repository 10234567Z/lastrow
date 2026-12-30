// WebKit can leave a paused WebM seek pending after several range requests.
// Retry the requested frame once, and only if buffering has stopped progressing.
export function recoverWebMSeeks(video: HTMLVideoElement) {
  const controller = new AbortController()
  const { signal } = controller
  let timer: ReturnType<typeof setTimeout>
  let retried = -1

  function watch() {
    clearTimeout(timer)
    const target = video.currentTime
    if (!video.seeking || Math.abs(retried - target) < .1) return
    timer = setTimeout(() => {
      if (!video.seeking || video.error || video.readyState < video.HAVE_CURRENT_DATA ||
          Math.abs(video.currentTime - target) > .1 || navigator.onLine === false) return
      retried = target
      const { paused, playbackRate } = video
      video.load()
      if (paused) video.pause()
      // Setting currentTime before metadata arrives can leave WebKit at 0:00.
      video.addEventListener('loadedmetadata', () => {
        video.currentTime = target
        video.playbackRate = playbackRate
        if (!paused) void video.play().catch(() => { /* Native controls remain available. */ })
      }, { once: true, signal })
    }, 4_000)
  }

  video.addEventListener('seeking', watch, { signal })
  video.addEventListener('progress', watch, { signal })
  video.addEventListener('seeked', () => clearTimeout(timer), { signal })
  return () => {
    clearTimeout(timer)
    controller.abort()
  }
}
