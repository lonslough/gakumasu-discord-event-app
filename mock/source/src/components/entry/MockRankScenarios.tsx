import type { MockEntryScenario } from '../../lib/supabase'

const scenarios: [MockEntryScenario, string][] = [
  ['normal', '通常（保存済み回答からN位を計算）'],
  ['score', 'N位の得点あり（25,300）'],
  ['zero', 'N位の得点が0ポイント'],
  ['hundred', '100位の得点あり（12,000・表示だけの模擬）'],
  ['shortage', '人数不足（最下位の得点：25,300）'],
  ['empty', '確認済み得点0件（-）'],
  ['pending', '本人が確認待ちでも表示'],
  ['invalid', '本人が対象外でも表示'],
  ['no-score', '本人が得点未登録でも表示'],
  ['loading', 'ポイント読込中を維持'],
  ['error', 'ポイント取得失敗'],
  ['before', '応募受付開始前（非表示）'],
  ['after', '応募受付終了後（非表示）'],
]

export function MockRankScenarios({ value, onChange }: {
  value: MockEntryScenario
  onChange: (value: MockEntryScenario) => void
}) {
  return (
    <details className="mock-rank-controls">
      <summary>モック確認：入賞ライン（v21）</summary>
      <p>通常は保存済み回答から計算し、それ以外は表示状態だけを模擬します。未回答・N未設定では表示しません。本体には追加しません。</p>
      <label>確認する状態
        <select value={value} onChange={event => onChange(event.target.value as MockEntryScenario)}>
          {scenarios.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <p>本人の入賞状況にかかわらず、同じ分類のN位の確認済み得点を表示します。人数がN未満なら最下位の確認済み得点を表示します。user5とadminは未回答で非表示です。</p>
      <p>取得失敗時に再試行ボタンはありません。模擬エラーからの復旧は「通常」に戻して確認してください。再読み込みでモック全体が初期化されます。</p>
    </details>
  )
}
