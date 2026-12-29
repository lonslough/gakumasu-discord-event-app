import { useState } from 'react'
import { createBotRegistrationPreview, type BotAuthentication, type BotScenario, type BotPreviewResponse } from '../lib/mockBotRegistration'
import { mockUsers } from '../lib/supabase'

const preview = createBotRegistrationPreview({
  existingIds: () => mockUsers.map(user => user.user_id),
  onCreated: userId => {
    const timestamp = new Date().toISOString()
    mockUsers.push({ id: `bot-${userId}`, user_id: userId, role: 'user', created_at: timestamp, updated_at: timestamp })
  },
})

export function MockBotRegistration({ onCreated }: { onCreated: () => void }) {
  const [body, setBody] = useState(JSON.stringify({ userId: 'bot-participant', password: 'SamplePass8!' }, null, 2))
  const [authentication, setAuthentication] = useState<BotAuthentication>('valid')
  const [scenario, setScenario] = useState<BotScenario>('normal')
  const [response, setResponse] = useState<BotPreviewResponse | null>(null)
  const submit = () => {
    const result = preview.request(body, authentication, scenario)
    setResponse(result)
    if (result.status === 201) onCreated()
  }
  return (
    <details className="card mock-bot-registration">
      <summary>モック確認：Discord Bot登録API（v22）</summary>
      <p>新しいAPIの契約確認用です。本番画面には追加しません。通信・永続化は行いません。実際のキーやパスワードを入力しないでください。</p>
      <p><code>POST /functions/v1/register-bot-user</code><br /><code>X-Registration-Key: &lt;Bot専用キー&gt;</code></p>
      <p>一般ユーザーを1名ずつ登録。8〜64文字の半角英数字・記号・スペースで、大文字・小文字・数字が各1文字以上必要です。指定パスワードは応答に含めません。</p>
      <div className="mock-bot-options">
        <label>Botの認証（模擬）
          <select value={authentication} onChange={event => setAuthentication(event.target.value as BotAuthentication)}>
            <option value="valid">有効な専用キー</option><option value="missing">キーなし</option><option value="invalid">無効な専用キー</option>
          </select>
        </label>
        <label>APIの状態（模擬）
          <select value={scenario} onChange={event => setScenario(event.target.value as BotScenario)}>
            <option value="normal">通常</option><option value="unconfigured">専用キー未設定</option><option value="failure">作成失敗（変更なし）</option>
          </select>
        </label>
      </div>
      <label>リクエストJSON（サンプル専用）
        <textarea value={body} onChange={event => setBody(event.target.value)} rows={6} spellCheck={false} autoComplete="off" />
      </label>
      <div className="mock-bot-actions">
        <button type="button" className="button primary" onClick={submit}>APIリクエストを模擬実行</button>
        <button type="button" className="button secondary" onClick={() => { preview.resetLimit(); setResponse(null) }}>模擬の回数制限をリセット</button>
      </div>
      <p>認証済みリクエストは失敗も含め直近60秒に10回まで。11回目は429とRetry-Afterです。ID重複は409で、既存パスワードは変更しません。</p>
      {response && <div role="status" aria-live="polite">
        <h3>HTTP {response.status}</h3>
        {response.headers && <p>Retry-After: {response.headers['Retry-After']} 秒</p>}
        <pre>{JSON.stringify(response.body, null, 2)}</pre>
        {response.status === 201 && <p>モックのユーザー一覧へ追加しました。実際のAuth登録・指定パスワードでのログインは本体実装後に検証します。</p>}
      </div>}
    </details>
  )
}
