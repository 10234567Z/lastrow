# What the planner found in seven lecture PDFs

We ran the same text extraction and framing code used in the editor on 398 pages. The display was 16:9 and the reading size was line 4 (a nominal font size of 3.5% of the screen height). Each page started with its full-slide view and could have up to three automatic close-ups. The planner skips views below 1.05× to avoid repeating the overview. No manual edits were made.

| Source | PDF SHA-256 prefix | Pages | Pages with close-ups | Close-ups | Small runs | Reached size |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [IIT Bombay · Data structures, Hindi](https://www.cse.iitb.ac.in/~akg/courses/2025-ds/lec-01-why-ds.hindi.pdf) | `7be64b2d7891` | 43 | 33 | 61 | 507 | 311 |
| [IIT Bombay · Heaps](https://www.cse.iitb.ac.in/~akg/courses/2025-ds/lec-08-heap.pdf) | `8f2457965501` | 47 | 20 | 31 | 437 | 260 |
| [IIT Bombay · Graphs](https://www.cse.iitb.ac.in/~akg/courses/2025-ds/lec-13-graph.pdf) | `6fe9a823a748` | 46 | 29 | 38 | 396 | 214 |
| [IIT Bombay · Shortest paths](https://www.cse.iitb.ac.in/~akg/courses/2025-ds/lec-17-sp.pdf) | `f67e626286fb` | 32 | 11 | 14 | 220 | 92 |
| [MIT OpenCourseWare · Heaps and heap sort](https://ocw.mit.edu/courses/6-006-introduction-to-algorithms-fall-2011/8ebfeb1c645b10b3709919603e7d51be_MIT6_006F11_lec04.pdf) | `b4ae7535c7ae` | 28 | 8 | 11 | 93 | 93 |
| [Princeton · Greedy algorithms II](https://www.cs.princeton.edu/~wayne/kleinberg-tardos/pdf/04GreedyAlgorithmsII.pdf) | `4261bd8fc6cd` | 83 | 82 | 199 | 1,831 | 1,736 |
| [Stanford · CS231n lecture 3](https://cs231n.stanford.edu/slides/2025/lecture_3.pdf) | `daa797312883` | 119 | 26 | 28 | 179 | 70 |
| **Total** | | **398** | **209** | **382** | **3,663** | **2,776** |

## How to interpret the counts

A **run** is a piece of positioned PDF text. It can be a number, word, or line. The extractor merges adjacent fragments when they share a baseline and a similar size. The planner filters out duplicates, decorative separators and isolated page numbers before counting. A run counts as **small** when its estimated font size on the fitted slide falls below the chosen line. It **reaches size** when at least one close-up contains the entire run at or above that threshold. The same run counts once even if several views include it.

All 398 pages contained some positioned text. Pictures, text embedded in images, and details drawn as paths are outside these counts. Running titles and footers can count as small even when the planner deliberately avoids giving them a separate stop. Long lines, extremely small labels, and crowded pages can also remain below the chosen size. The editor’s **Show small text** highlights these areas for review.

With the larger line 3 (4.6%), 311 pages received 620 close-ups. Of 6,694 small runs, 4,917 reached the target. These measurements describe the geometry of this sample. They do not establish how many people could read a particular slide or whether learning improved.

## Reproduce

After `npm ci`, download the linked source PDFs into a separate folder. Check the printed hash prefixes against the table; authors may update files at the same URLs.

```sh
npm run measure -- /path/to/lectures/*.pdf
npm run measure -- --line=3 /path/to/lectures/*.pdf
```

The script processes local files and prints aggregate counts for each file. For a quick visual check, open [the two original exercises](shortest-paths.pdf) on a 16:9 screen, select line 4, and press **Present**. Each diagram should have a single close-up, on opposite sides of the two slides.
