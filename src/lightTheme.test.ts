import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

function luminance(hex: string) {
  const linear = hex.match(/../g)!.map(channel => {
    const value = parseInt(channel, 16) / 255
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4
  })
  return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2]
}
it('keeps light-theme body text, buttons and navigation accents legible', () => {
  const styles = readFileSync(resolve('src/styles.css'), 'utf8')
  const light = styles.split(":root[data-theme='light'] {")[1].split('}')[0]
  const read = (token: string) => luminance(light.match(new RegExp('--' + token + ':#([0-9a-f]{6})'))![1])
  for (const [fg,bg] of [
    ['color-text-muted','color-bg-app'], ['color-text-secondary','color-bg-surface'],
    ['color-accent-gold','color-bg-surface'], ['color-accent-cyan','color-bg-surface'],
    ['color-text-inverse','color-action-primary'], ['on-command-gold','color-bg-sidebar-raised'],
  ]) {
    const values = [read(fg),read(bg)].sort((a,b)=>b-a)
    expect((values[0]+.05)/(values[1]+.05), fg).toBeGreaterThanOrEqual(4.5)
  }
})
