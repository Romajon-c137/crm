'use client'
import {
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { ReactQueryDevtools } from '@tanstack/react-query-devtools'

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: 5 * 60 * 1000,
      }
    }
  }))

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      {!/^\/(ru|en)\/?$/.test(pathname) && !pathname?.endsWith('/login') && !pathname?.endsWith('/settings') && (
        <ReactQueryDevtools initialIsOpen={false} buttonPosition="top-right" />
      )}
    </QueryClientProvider>
  )
}