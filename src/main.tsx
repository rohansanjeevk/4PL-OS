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

createRoot(document.getElementById('root')!).render(<App />)
