import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { PlaygroundsRedirect } from './routeRedirects'

function LocationEcho() {
  const loc = useLocation()
  return <div data-testid="location-echo">{loc.pathname + loc.search + loc.hash}</div>
}

describe('PlaygroundsRedirect (ADR 0010)', () => {
  it('redirects bare /playgrounds to /journal with :playground{} scope', () => {
    render(
      <MemoryRouter initialEntries={['/playgrounds']}>
        <Routes>
          <Route path="/playgrounds" element={<PlaygroundsRedirect />} />
          <Route path="/journal" element={<LocationEcho />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByTestId('location-echo').textContent).toBe(
      `/journal?q=${encodeURIComponent(':playground{}')}`,
    )
  })

  it('preserves existing ?q= query parameter when redirecting', () => {
    const customQ = ':note{source:playground,tag:emom}'
    render(
      <MemoryRouter initialEntries={[`/playgrounds?q=${encodeURIComponent(customQ)}`]}>
        <Routes>
          <Route path="/playgrounds" element={<PlaygroundsRedirect />} />
          <Route path="/journal" element={<LocationEcho />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByTestId('location-echo').textContent).toBe(
      `/journal?q=${encodeURIComponent(customQ)}`,
    )
  })

  it('preserves extra query parameters like ?layout=cards while adding default playground scope', () => {
    render(
      <MemoryRouter initialEntries={['/playgrounds?layout=cards']}>
        <Routes>
          <Route path="/playgrounds" element={<PlaygroundsRedirect />} />
          <Route path="/journal" element={<LocationEcho />} />
        </Routes>
      </MemoryRouter>,
    )
    const echoed = screen.getByTestId('location-echo').textContent ?? ''
    const url = new URL(echoed, 'http://localhost')
    expect(url.pathname).toBe('/journal')
    expect(url.searchParams.get('layout')).toBe('cards')
    expect(url.searchParams.get('q')).toBe(':playground{}')
  })
})
