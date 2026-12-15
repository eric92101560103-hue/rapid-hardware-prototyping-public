import { useCallback, useEffect, useRef, useState } from 'react'

export function useLiveData<T>(load: () => Promise<T>, initial: T, polling: boolean) {
  const [data, setData] = useState(initial)
  const [checked, setChecked] = useState<number | null>(null)
  const [error, setError] = useState('')
  const sequence = useRef(0)
  const refresh = useCallback(async () => {
    const version = ++sequence.current
    try {
      const result = await load()
      if (version === sequence.current) {
        setData(result)
        setChecked(Date.now())
        setError('')
      }
    } catch (failure) {
      if (version === sequence.current) setError(failure instanceof Error ? failure.message : '讀取失敗')
      throw failure
    }
  }, [load])
  useEffect(() => {
    let mounted = true
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try { await refresh() } catch { /* The panel keeps the last snapshot and shows its timestamp. */ }
      if (mounted && polling) timer = setTimeout(poll, 2500)
    }
    void poll()
    return () => { mounted = false; clearTimeout(timer); sequence.current++ }
  }, [refresh, polling])
  return { data, checked, error, refresh }
}
