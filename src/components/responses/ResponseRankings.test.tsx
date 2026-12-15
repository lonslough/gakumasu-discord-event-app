import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { ResponseRankings } from './ResponseRankings'

afterEach(cleanup)

it.each([[1, 1], [5, 5], [100, 10], [null, 3]])('N=%sの表示順位だけを強調する', (limit, count) => {
  const characters = [{ id: 'sena', name: '星南', shortName: '星南', enabled: true }]
  const rankings = { sena: { open: Array.from({ length: 12 }, (_, i) => ({
    id: `row-${i}`, discord_username: `名前${i}`, producer_name: `P${i}`, review: { confirmed_score: 100 - i },
  })) } }
  const { container } = render(<ResponseRankings characters={characters} rankings={rankings} awardRankLimit={limit} />)
  expect(container.querySelectorAll('.division-ranking:first-child li.top')).toHaveLength(count!)
  expect(container.querySelectorAll('.division-ranking:first-child li')).toHaveLength(10)
  expect(screen.queryByText('名前10')).not.toBeInTheDocument()
})
