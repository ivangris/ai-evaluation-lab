import { Sun, Moon } from 'lucide-react'
import { useEffect, useState } from 'react'

export function ThemeButton() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark')
  function apply(next: boolean) {
    document.documentElement.dataset.theme = next ? 'dark' : 'light'
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = next
      ? '#0b1120'
      : '#f6f7fb'
    setDark(next)
    window.dispatchEvent(new Event('cityscope-theme'))
  }
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key === 'cityscope-theme' || e.key === null) apply(e.newValue !== 'light')
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode'
  return (
    <button
      className="theme-button"
      aria-label={label}
      title={label}
      onClick={() => {
        apply(!dark)
        try {
          localStorage.setItem('cityscope-theme', dark ? 'light' : 'dark')
        } catch {}
      }}
    >
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  )
}
