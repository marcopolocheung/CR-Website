'use client'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

/** Files is now a tab in Forms; old links and bookmarks still open it. */
export default function Page() {
  const router = useRouter()
  useEffect(() => router.replace('/internal/forms#files'), [router])
  return null
}
