Phase 4: Implementation & Deploy

Tech stack: Vanilla HTML5 Canvas + CSS + JavaScript (no frameworks, no build step)

To run locally: just open index.html in any browser.
To deploy: upload index.html to GitHub Pages, Netlify, or Vercel — it's one file.

Features implemented:
- All 5 required keyboard actions (B, D, M, R, Esc)
- Save/Load polyline data as JSON
- Insert point on segment midpoint
- 50-level undo (Ctrl+Z)
- Adjustable snap radius
- Per-polyline color and stroke width
- Named polyline list panel

Data structure: Array of objects { pts:[{x,y}], color, width, name }
Max polylines: 100

Challenges:
- Move mode requires live vertex drag preview before second click
- Delete must reconnect the two neighbouring vertices cleanly
- Segment midpoint detection needs a different snap formula than vertex detection