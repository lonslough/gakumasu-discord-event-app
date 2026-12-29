import { useState } from 'react'
import { createBotRegistrationPreview, type BotAuthentication, type BotOperation, type BotScenario, type BotPreviewResponse } from '../lib/mockBotRegistration'
import { mockUsers } from '../lib/supabase'

const preview = createBotRegistrationPreview({
  users: () => mockUsers,
  onCreated: userName => {
    const timestamp = new Date().toISOString()
    mockUsers.push({ id: `bot-${userName}`, user_id: userName, role: 'user', created_at: timestamp, updated_at: timestamp })
  },
})

const sampleBody = (operation: BotOperation) => JSON.stringify({
  userId: '123456789012345678', userName: operation === 'register' ? 'bot-participant' : 'user1',
}, null, 2)

export function MockBotRegistration({ onCreated }: { onCreated: () => void }) {
  const [operation, setOperation] = useState<BotOperation>('register')
  const [body, setBody] = useState(sampleBody('register'))
  const [authentication, setAuthentication] = useState<BotAuthentication>('valid')
  const [scenario, setScenario] = useState<BotScenario>('normal')
  const [responses, setResponses] = useState<BotPreviewResponse[]>([])
  const [pending, setPending] = useState(false)
  const submit = async (concurrent = false) => {
    setPending(true)
    setResponses([])
    try {
      const results = await Promise.all(Array.from({ length: concurrent ? 2 : 1 }, () => preview.request(body, authentication, scenario, operation)))
      setResponses(results)
      if (results.some(result => result.status === 201)) onCreated()
    } finally {
      setPending(false)
    }
  }
  return (
    <details className="card mock-bot-registration">
      <summary>モック確認：Discord Bot登録・パスワード再生成API（v24）</summary>
      <p>レビュー用の模擬操作です。本番画面には追加しません。通信・永続化は行いません。実際のキーやパスワードを入力しないでください。</p>
      <fieldset disabled={pending} className="mock-bot-fields">
        <div className="mock-bot-options">
          <label>確認するAPI
            <select value={operation} onChange={event => {
              const next = event.target.value as BotOperation
              setOperation(next); setBody(sampleBody(next)); setResponses([]); setScenario('normal')
            }}>
              <option value="register">ユーザー登録</option><option value="reset">パスワード再生成</option>
            </select>
          </label>
          <label>Botの認証（模擬）
            <select value={authentication} onChange={event => setAuthentication(event.target.value as BotAuthentication)}>
              <option value="valid">有効な共通キー</option><option value="missing">キーなし</option><option value="invalid">無効なキー</option>
            </select>
          </label>
          <label>APIの状態（模擬）
            <select value={scenario} onChange={event => setScenario(event.target.value as BotScenario)}>
              <option value="normal">通常</option><option value="unconfigured">共通キー未設定</option><option value="failure">更新前に失敗（変更なし）</option>
              {operation === 'reset' && <option value="busy">同じユーザーを処理中</option>}
            </select>
          </label>
        </div>
        <p><code>POST /functions/v1/{operation === 'register' ? 'register-bot-user' : 'reset-bot-user-password'}</code><br /><code>X-Registration-Key: &lt;登録APIと共通のBot専用キー&gt;</code></p>
        <p><code>userId</code>はDiscord ID（数字の文字列）で、成功応答へそのまま返すだけです。保存・紐付け・本人照合には使いません。<code>userName</code>をアプリのログインIDとして使います。前後空白を除去・小文字化し、半角英数字と<code> . _ - </code>の3〜32文字を受け付けます。</p>
        <label>リクエストJSON（サンプル専用）
          <textarea value={body} onChange={event => setBody(event.target.value)} rows={5} spellCheck={false} autoComplete="off" />
        </label>
        <div className="mock-bot-actions">
          <button type="button" className="button primary" onClick={() => void submit()}>APIリクエストを模擬実行</button>
          {operation === 'reset' && <button type="button" className="button secondary" onClick={() => void submit(true)}>同じリクエストを同時に2件実行</button>}
          <button type="button" className="button secondary" onClick={() => { preview.resetLimit(operation); setResponses([]) }}>このAPIの模擬回数制限をリセット</button>
        </div>
      </fieldset>
      {pending && <p role="status">処理中です…</p>}
      <p>登録・再生成はそれぞれ独立して直近60秒に10回まで。認証後の入力不正・失敗・競合も計上し、11回目は429とRetry-Afterです。実際のキーは両APIで共通です。</p>
      {operation === 'register'
        ? <p>同じuserNameの登録は409です。同じDiscord IDでも別のuserNameなら登録できます。userNameのない旧形式や、passwordなど余分なフィールドは400です。</p>
        : <p>userNameで既存の一般ユーザーを探します。未登録は404、管理者（admin）は403、同時処理の競合は409です。成功応答を受け取れず再送すると、新しく生成し直し、直前のパスワードは使えなくなります。追加のログアウト処理は行いません。</p>}
      <p>成功時だけ、既存と同じ英大文字・英小文字・数字を含む12文字のpasswordを返します。実Authでの設定・ログイン・旧パスワード失効・セッションの動作は本体実装後の検証対象です。</p>
      {responses.length > 0 && <div role="status" aria-live="polite">
        {responses.map((response, index) => <div key={index}>
          <h3>{responses.length > 1 ? `${index + 1}件目：` : ''}HTTP {response.status}</h3>
          {response.headers && <p>Retry-After: {response.headers['Retry-After']} 秒</p>}
          <pre>{JSON.stringify(response.body, null, 2)}</pre>
          {response.status === 201 && <p>userNameをログインIDとしてモックのユーザー一覧へ追加しました。Discord IDは保存していません。</p>}
          {response.status === 200 && <p>再生成の成功応答を模擬しました。回答・プロフィールは変更していません。</p>}
        </div>)}
        <p>表示したpasswordはモック専用です。このモックではAuthへ設定・保持しません。再読み込みでモックのデータと回数を初期化します。</p>
      </div>}
    </details>
  )
}
