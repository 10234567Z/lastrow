# LastRow

**Let the last row decide.** Open a lecture PDF, ask someone at the back what they can read, and present with close-ups of the small print.

[Open LastRow](https://10234567z.github.io/lastrow/) · [Watch the demo (2:53)](https://10234567z.github.io/lastrow/#demo) · [Quick tour (0:58)](https://10234567z.github.io/lastrow/#watch) · [Try the lesson](https://10234567z.github.io/lastrow/#lesson)

## Is that 15 or 1.5 minutes?

One decimal point changes the fastest route from A to D. Try it on a projector:

1. **Open a PDF.** Use your own slides or [open the two-page lesson in LastRow](https://10234567z.github.io/lastrow/#lesson). You can also [download the PDF](docs/shortest-paths.pdf).
2. **Choose a line from the back.** Click **Pair phone** and scan the QR code. Read the chart on the projector. Tap the number of the smallest line you can read comfortably. You can also press that number on the laptop.
3. **Present.** In the recording, line 4 gives one close-up per slide. Tap **Present**, then **Next** to see the decimal. Tap **Next** for slide two. The graph has moved left. Tap **Next** again and the close-up follows it.

| Full slide | Next view |
| --- | --- |
| ![A route problem with small travel times on the right](docs/screenshots/04-full-slide.png) | ![The same graph enlarged, with 1.5 minutes between B and D](docs/screenshots/05-close-up.png) |

Try **Reading size** on the same first slide at 16:9. Line 3 gives two close-ups: the graph and the instructions. Line 4 gives just the graph. On line 5, the text already meets the target, so the full slide stands alone. The number of views can change with the display. [Try it with a class](docs/demo.md).

![The same slide with two extra views on line 3, one on line 4 and none on line 5](docs/screenshots/reading-sizes.webp)

On the laptop, **→** advances one view, **←** goes back and **↓** jumps to the next slide. **O** shows the full slide, **Esc** returns to review and **?** lists shortcuts.

[Print the one-page guide](https://10234567z.github.io/lastrow/classroom-guide.pdf) for the questions, answers and a QR code that opens the lesson. To use an ordinary PDF viewer, [download the four-page presentation](https://10234567z.github.io/lastrow/shortest-paths-presented.pdf) saved in the demo.

## Before class

- **Review the boxes.** Preview each one, change the reading size, or draw your own. **Show small text** marks what still falls below the target. Scans and text embedded in pictures need manual boxes.
- **Use the classroom display.** For the closest match, go full screen before choosing a line. Presenting keeps the reviewed sequence even if you resize the window. Return to review to recalculate automatic views for a different screen.
- **Pair a phone.** Use the same Wi-Fi with internet access. The first phone to scan and connect can choose the line and control the slides. If the network blocks direct connections, use the keyboard or the on-screen controls.
- **Prepare for no Wi-Fi.** Choose **Use offline → Download app** while online. After **Ready offline**, reopen the same address in the same browser. Bring your PDF separately.
- **Take a copy.** **Save PDF** puts each full slide before its close-ups. The copy is image-based; keep the original for selectable text and links.

![Reviewing the automatically framed graph in LastRow](docs/screenshots/03-review.png)

## How it works

[PDF.js](src/engine/pdf.ts) renders the original page and exposes [positioned text](src/engine/textGeometry.ts). The [planner](src/engine/framing.ts) estimates how large that text will appear on the presentation screen. It groups nearby labels, scores possible crops by how much text reaches the chosen size and penalizes cuts through other lines. It suggests up to three close-ups per page, with up to 6× automatic zoom. The [presenter](src/session/Slide.tsx) renders each region again at display resolution.

On [398 pages from seven public lectures](docs/measurements.md), line 4 at 16:9 produced 382 close-ups. Of 3,663 small text runs, 2,776 reached the target size. This measures PDF geometry; actual readability depends on the room and the reader.

**Privacy:** Opening, presenting and [exporting](src/engine/export.ts) happen in your browser. There is no account or PDF upload. The optional [phone controller](src/remote/link.ts) uses PeerJS for signaling and Cloudflare STUN for address discovery. The encrypted WebRTC data channel carries a pairing token, screen modes and button presses. The offline installation caches application files only.

## Run locally

With Node.js 24 and npm:

```sh
npm ci
npm run dev
```

The app uses React, TypeScript and Vite. Run `npm run typecheck`, `npm test` and `npm run build` to check a build.

[Browser tests and deployment](docs/development.md) · [Classroom script and lecture credit](docs/demo.md) · [Measurements](docs/measurements.md) · [Third-party notices](https://10234567z.github.io/lastrow/third-party-licenses.txt)
