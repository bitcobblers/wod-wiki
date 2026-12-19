import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'

describe('happy-dom date input probe', () => {
  it('defaultValue react render then set', () => {
    const { container, unmount } = render(<input id="x" type="date" defaultValue="2026-01-01" />)
    const el = container.querySelector('#x') as HTMLInputElement
    const beforeAttr = el.getAttribute('value')
    el.value = '2099-08-02'
    const afterAttr = el.getAttribute('value')
    expect({ beforeAttr, afterAttr, val: el.value }).toEqual({ beforeAttr: '2026-01-01', afterAttr: '2099-08-02', val: '2099-08-02' })
    unmount()
  })
  it('value prop react render then set', () => {
    const { container, unmount } = render(<input id="y" type="date" value="2026-01-01" readOnly />)
    const el = container.querySelector('#y') as HTMLInputElement
    el.value = '2099-08-02'
    expect({ attr: el.getAttribute('value'), val: el.value }).toEqual({ attr: '2099-08-02', val: '2099-08-02' })
    unmount()
  })
})
