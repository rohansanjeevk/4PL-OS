import { inPractice } from './kernel/practice' // first: the practice copy has storage of its own (#1625)
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { installErrorReport } from './kernel/errorreport'

if (!inPractice) installErrorReport() // standalone with a backend only: counts errors inside the page for the uptime record (#488)

const draw = () => {
  createRoot(document.getElementById('root')!).render(<App />)
  fontsWhenIdle()
}
// Fonts load at runtime so the single-file bundle stays self-contained, but only once the first screen
// has painted and the browser is idle (#2123): on a mid-range phone on a slow line the font stylesheet
// and its files otherwise compete with the first screen's own script, and they are not counted in the
// first-screen budget (scripts/bundle-limit.mjs). The page reads in the system font until they arrive;
// display=swap already asked for that swap.
const fonts = () => {
  const font = document.createElement('link')
  font.rel = 'stylesheet'
  font.href = 'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap'
  document.head.appendChild(font)
}
const fontsWhenIdle = () => {
  const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, opts: { timeout: number }) => void }).requestIdleCallback
  if (idle) idle(fonts, { timeout: 2000 })
  else setTimeout(fonts, 1000)
}

// Only somebody who chose another look, light or dark waits, for its stylesheet; everybody else never loads it (#1506)
let chose = false
try { chose = !!(localStorage.getItem('fourpl.look') || localStorage.getItem('fourpl.scheme')) } catch { /* storage switched off */ }
// A look that is slow or never comes must not leave a blank page: after two seconds the app is drawn in Current, and the look
// goes on when it arrives.
if (chose) void Promise.race([import('./ui/look').then((m) => m.startLook()).catch(() => undefined), new Promise((r) => setTimeout(r, 2000))]).then(draw)
else draw()
