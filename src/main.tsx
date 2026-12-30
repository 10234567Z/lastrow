import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import './ui/base.css'
import App from './App'
import { Spinner } from './ui/Shared'

const Remote = lazy(() => import('./remote/Remote'))
const code = new URLSearchParams(location.hash.slice(1)).get('remote')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={<main className="busy"><Spinner /></main>}>
      {code === null ? <App /> : <Remote code={code} />}
    </Suspense>
  </StrictMode>,
)
