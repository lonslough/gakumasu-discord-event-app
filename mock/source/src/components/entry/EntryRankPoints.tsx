export type EntryRankResult =
  | { status: 'score'; score: number }
  | { status: 'loading' | 'guaranteed' | 'hidden' | 'closed' | 'error'; score: null }

export function EntryRankPoints({ result }: { result: EntryRankResult }) {
  if (result.status === 'hidden' || result.status === 'closed') return null
  return (
    <section className="entry-rank-points entry-award-line" aria-labelledby="entry-rank-heading" aria-busy={result.status === 'loading'}>
      <h2 id="entry-rank-heading">入賞ライン</h2>
      <div aria-live="polite">
        {result.status === 'loading' && <div className="spinner" aria-label="ポイントを読み込み中" />}
        {result.status === 'score' && <p className="entry-rank-score">{result.score.toLocaleString('ja-JP')}</p>}
        {result.status === 'guaranteed' && <p className="entry-rank-first">入賞確定</p>}
        {result.status === 'error' && <p className="field-error" role="alert">ポイントを取得できませんでした</p>}
      </div>
    </section>
  )
}
