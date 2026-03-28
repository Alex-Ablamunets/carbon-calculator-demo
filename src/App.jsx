import { useEffect, useState } from 'react'
import { supabase } from './supabaseClient'

function App() {
  const [status, setStatus] = useState('loading')
  const [errorMessage, setErrorMessage] = useState('')

  useEffect(() => {
    let cancelled = false

    async function testSessionsRead() {
      const { error } = await supabase.from('sessions').select('*').limit(1)

      if (cancelled) return

      if (error) {
        setStatus('error')
        setErrorMessage(error.message)
      } else {
        setStatus('ok')
      }
    }

    testSessionsRead()

    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="p-8">
      {status === 'loading' && <p>Checking Supabase…</p>}
      {status === 'ok' && <p>Connected to Supabase!</p>}
      {status === 'error' && <p>Error: {errorMessage}</p>}
    </div>
  )
}

export default App
