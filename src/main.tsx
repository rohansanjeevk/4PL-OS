// Fonts load at runtime so the single-file bundle stays self-contained
const font = document.createElement('link')
font.rel = 'stylesheet'
font.href = 'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap'
document.head.appendChild(font)
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { installErrorReport } from './kernel/errorreport'

installErrorReport() // standalone with a backend only: counts errors inside the page for the uptime record (#488)

const draw = () => createRoot(document.getElementById('root')!).render(<App />)
// Only somebody who chose another look, light or dark waits, for its stylesheet; everybody else never loads it (#1506)
let chose = false
try { chose = !!(localStorage.getItem('fourpl.look') || localStorage.getItem('fourpl.scheme')) } catch { /* storage switched off */ }
if (chose) void import('./ui/look').then((m) => m.startLook()).catch(() => undefined).then(draw)
else draw()
