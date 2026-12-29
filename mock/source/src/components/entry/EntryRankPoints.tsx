export type EntryRankResult =
  | { status: 'score'; score: number }
  | { status: 'loading' | 'empty' | 'hidden' | 'closed' | 'error'; score: null }

export function EntryRankPoints({ result }: { result: EntryRankResult }) {
  if (result.status === 'hidden' || result.status === 'closed') return null
  return (
    <section className="entry-rank-points entry-award-line" aria-labelledby="entry-rank-heading" aria-busy={result.status === 'loading'}>
      <h2 id="entry-rank-heading">入賞ライン<small className="entry-award-provisional">（暫定）</small></h2>
      <div aria-live="polite">
        {result.status === 'loading' && <div className="spinner" aria-label="ポイントを読み込み中" />}
        {result.status === 'score' && <p className="entry-rank-score">{result.score.toLocaleString('ja-JP')}</p>}
        {result.status === 'empty' && <p className="entry-rank-score">-</p>}
        {result.status === 'error' && <p className="field-error" role="alert">ポイントを取得できませんでした</p>}
      </div>
    </section>
  )
}
