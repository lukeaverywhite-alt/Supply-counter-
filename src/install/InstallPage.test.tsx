import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { InstallPage } from './InstallPage'

afterEach(() => vi.restoreAllMocks())

describe('phone installation from the README', () => {
  it('shows the Safari steps on iPhone and links back to the normal app', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('iPhone')
    render(<InstallPage />)
    expect(screen.getByText('Add to Home Screen')).toBeVisible()
    expect(screen.queryByRole('heading', { name: /Android/ })).toBeNull()
    expect(screen.getByRole('link', { name: 'Continue to ARGUS' })).toHaveAttribute('href', import.meta.env.BASE_URL)
  })

  it('keeps the Chrome menu steps available when the native prompt is dismissed', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Android')
    render(<InstallPage />)
    expect(screen.queryByRole('heading', { name: /iPhone/ })).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    const prompt = vi.fn().mockResolvedValue(undefined)
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt })
    fireEvent(window, event)
    expect(event.defaultPrevented).toBe(true)
    expect(prompt).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Install ARGUS' }))
    expect(prompt).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('Install and create shortcut')).toBeVisible()
    fireEvent(window, new Event('appinstalled'))
    expect(screen.getByRole('status')).toHaveTextContent('ARGUS shield')
  })
})
