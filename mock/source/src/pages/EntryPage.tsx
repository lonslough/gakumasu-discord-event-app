import { allCharactersIncluded, unspecifiedCharacterId } from '../lib/characters'
import { PageImage } from '../components/PageImageState'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { EntryFormFields } from '../components/entry/EntryFormFields'
import { EntryRankPoints, type EntryRankResult } from '../components/entry/EntryRankPoints'
import { MockRankScenarios } from '../components/entry/MockRankScenarios'
import { Modal } from '../components/Modal'
import { useAuth } from '../contexts/AuthContext'
import {
  createInitialEntryValues,
  entryValuesFromSubmission,
  getSettingsRefreshDelay,
  saveEntry,
} from '../lib/entryService'
import { getMockEntryScenario, setMockEntryScenario, supabase, type MockEntryScenario } from '../lib/supabase'
import { siteAssetUrl, useSiteConfig } from '../lib/siteConfig'
import { validateEntry, type EntryValues } from '../lib/validation'
import { divisionIds } from '../lib/divisions'
import type { EventSettings, Submission } from '../types'

const formatPeriodDate = (value: string) =>
  new Date(value).toLocaleString('ja-JP', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

function saveFailureMessage(error: unknown): string {
  if (!(error instanceof Error))
    return '回答の保存に失敗しました。入力内容は維持されています。'

  switch (error.message) {
    case 'compression':
      return '画像を圧縮できませんでした。別の画像形式でお試しください。'
    case 'period':
      return '現在は応募期間外のため、回答を送信できません。'
    case 'upload':
      return '画像のアップロードに失敗しました。通信状態を確認してください。'
    default:
      return '回答の保存に失敗しました。入力内容は維持されています。'
  }
}

export function EntryPage() {
  const siteConfig = useSiteConfig()
  const { session } = useAuth()
  const location = useLocation()
  const [values, setValues] = useState<EntryValues>(createInitialEntryValues)
  const [existing, setExisting] = useState<Submission | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [confirming, setConfirming] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')
  const [rules, setRules] = useState('')
  const [rulesLoading, setRulesLoading] = useState(true)
  const [eventSettings, setEventSettings] = useState<EventSettings | null>(null)
  const [showingRules, setShowingRules] = useState(false)
  const rulesAutoShown = useRef(false)
  const [rankResult, setRankResult] = useState<EntryRankResult>({ status: 'loading', score: null })
  const [rankRevision, setRankRevision] = useState(0)
  const [previewScenario, setPreviewScenario] = useState(getMockEntryScenario)

  useEffect(() => {
    if (!session || !eventSettings?.event_id || !eventSettings.accepting_submissions || eventSettings.award_rank_limit === null) {
      setRankResult({ status: 'closed', score: null })
      return
    }
    let cancelled = false
    setRankResult({ status: 'loading', score: null })
    const fetchRank = async () => {
      try {
        const { data, error } = await supabase.rpc('get_my_award_line', { p_event_id: eventSettings.event_id })
        if (!cancelled) setRankResult(error || !data ? { status: 'error', score: null } : data as EntryRankResult)
      } catch {
        if (!cancelled) setRankResult({ status: 'error', score: null })
      }
    }
    void fetchRank()
    return () => { cancelled = true }
  }, [session?.user.id, eventSettings?.event_id, eventSettings?.accepting_submissions, eventSettings?.award_rank_limit, rankRevision])

  const load = useCallback(async () => {
    if (!session || !eventSettings?.event_id) return
    const { data, error } = await supabase
      .from('submissions')
      .select('*')
      .eq('user_id', session.user.id)
      .eq('event_id', eventSettings.event_id)
      .maybeSingle()
    if (error) setFailure('回答情報の読み込みに失敗しました。')
    if (data) {
      const submission = data as Submission
      setExisting(submission)
      setValues(entryValuesFromSubmission(submission))
    }
    setLoading(false)
  }, [session, eventSettings?.event_id])
  useEffect(() => {
    void load()
  }, [load])
  const loadEventSettings = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_event_settings')
    if (error || !data) {
      setFailure('イベント設定の読み込みに失敗しました。')
      setRulesLoading(false)
      return null
    }
    const settings = data as EventSettings
    setRules(settings.rules_description)
    setEventSettings(settings)
    setRulesLoading(false)
    return settings
  }, [])
  useEffect(() => {
    void loadEventSettings()
  }, [loadEventSettings])
  useEffect(() => {
    if (!eventSettings) return
    const delay = getSettingsRefreshDelay(
      eventSettings.server_now,
      eventSettings.submission_start_at,
      eventSettings.submission_end_at,
    )
    if (delay === null) return
    const timer = window.setTimeout(() => void loadEventSettings(), delay)
    return () => window.clearTimeout(timer)
  }, [eventSettings, loadEventSettings])
  useEffect(() => {
    if (loading || rulesLoading || existing || rulesAutoShown.current) return
    rulesAutoShown.current = true
    setShowingRules(true)
  }, [existing, loading, rulesLoading])

  useEffect(() => {
    if (loading || rulesLoading || existing || !eventSettings) return
    const ids = divisionIds(eventSettings.division_settings)
    if (ids.length !== 1) return
    setValues(current => current.entryDivision === ids[0] ? current : { ...current, entryDivision: ids[0] })
  }, [loading, rulesLoading, existing, eventSettings])

  const requestSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!eventSettings?.accepting_submissions) {
      setFailure('現在は応募期間外のため、回答を送信できません。')
      return
    }
    const characterOptional = allCharactersIncluded(eventSettings.character_selection_mode, eventSettings.character_options)
    const nextErrors = validateEntry({ ...values, category: values.category === unspecifiedCharacterId ? '' : values.category }, {
      beginnerProof: Boolean(existing?.beginner_proof_image_path),
      loginDaysProof: Boolean(existing?.login_days_proof_image_path),
    }, eventSettings.division_settings, characterOptional)
    setErrors(nextErrors)
    if (!Object.keys(nextErrors).length) setConfirming(true)
  }

  const save = async () => {
    if (!session) return
    setConfirming(false)
    setSubmitting(true)
    setFailure('')
    setMessage('')
    try {
      const latestSettings = await loadEventSettings()
      if (!latestSettings?.accepting_submissions) throw new Error('period')
      const characterOptional = allCharactersIncluded(latestSettings.character_selection_mode, latestSettings.character_options)
      const category = characterOptional ? unspecifiedCharacterId : values.category
      if (!characterOptional && !latestSettings.character_options.some(c => c.enabled && c.id === category)) throw new Error('database')
      await saveEntry({ userId: session.user.id, eventId: latestSettings.event_id, values: {...values, category}, existing, divisions: latestSettings.division_settings })
      setMessage('回答を保存しました。')
      await load()
      setRankRevision((value) => value + 1)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (error) {
      let saveError = error
      if (
        error instanceof Error &&
        (error.message === 'upload' || error.message === 'database')
      ) {
        const latestSettings = await loadEventSettings()
        if (latestSettings && !latestSettings.accepting_submissions)
          saveError = new Error('period')
      }
      setFailure(saveFailureMessage(saveError))
    } finally {
      setSubmitting(false)
    }
  }

  if (loading)
    return (
      <main className="page">
        <div className="spinner" />
      </main>
    )
  let submitLabel = '回答を送信する'
  if (submitting) submitLabel = '送信中…'
  else if (existing) submitLabel = '回答を上書きする'

  return (
    <main className="page narrow">
      <PageImage className="entry-title-art" source={siteConfig.entryImage ? siteAssetUrl(siteConfig.entryImage) : undefined} failed={siteConfig.failed} alt="" />
      <div className="page-title">
        <div>
          <p className="eyebrow">EVENT ENTRY</p>
          <h1>{eventSettings?.event_name ?? '回答入力'}</h1>
          <p>イベントへの応募情報と確認画像を登録してください。</p>
        </div>
        <div className="page-title-actions">
          <button
            type="button"
            className="button rules-button small"
            onClick={() => setShowingRules(true)}
          >
            イベントルールを表示
          </button>
          {/* <span className="step-pill">入力内容は再送信で更新可能</span> */}
        </div>
      </div>
      {(location.state as { denied?: boolean } | null)?.denied && (
        <div className="notice error">管理画面を表示する権限がありません。</div>
      )}
      {eventSettings && !eventSettings.accepting_submissions && (
        <div className="notice error" role="status">
          {eventSettings.submission_start_at &&
          new Date(eventSettings.server_now) <
            new Date(eventSettings.submission_start_at)
            ? `応募受付は${formatPeriodDate(eventSettings.submission_start_at)}から開始します。現在は回答を入力・送信できません。`
            : `応募受付は${
                eventSettings.submission_end_at
                  ? formatPeriodDate(eventSettings.submission_end_at)
                  : ''
              }に終了しました。現在は回答を入力・更新できません。`}
        </div>
      )}
      {existing && (
        <div className="notice warning">
          すでに回答が登録されています。再度送信すると、以前の回答が上書きされます。
        </div>
      )}
      {message && (
        <div className="notice success" role="status">
          {message}
        </div>
      )}
      {failure && (
        <div className="notice error" role="alert">
          {failure}
        </div>
      )}
      {eventSettings?.accepting_submissions && eventSettings.award_rank_limit !== null && existing && <EntryRankPoints result={rankResult} />}
      <form onSubmit={requestSubmit} noValidate>
        <fieldset
          className="entry-form-fields"
          disabled={!eventSettings?.accepting_submissions}
        >
        <EntryFormFields
          values={values}
          errors={errors}
          existing={existing}
          hideCharacterSelection={allCharactersIncluded(eventSettings?.character_selection_mode, eventSettings?.character_options ?? [])}
          characters={eventSettings?.character_options ?? []}
          divisionSettings={eventSettings?.division_settings}
          onChange={(patch) =>
            setValues((current) => ({ ...current, ...patch }))
          }
        />
        </fieldset>
        <button
          className="button primary submit-button"
          disabled={submitting || !eventSettings?.accepting_submissions}
        >
          {submitLabel}
        </button>
      </form>
      <MockRankScenarios value={previewScenario} onChange={(scenario: MockEntryScenario) => {
        setMockEntryScenario(scenario)
        setPreviewScenario(scenario)
        setRankRevision((value) => value + 1)
        void loadEventSettings()
      }} />
      {confirming && (
        <Modal
          title="送信内容の確認"
          onClose={() => setConfirming(false)}
          actions={
            <>
              <button
                className="button secondary"
                onClick={() => setConfirming(false)}
              >
                キャンセル
              </button>
              <button
                className="button primary"
                disabled={!eventSettings?.accepting_submissions}
                onClick={() => void save()}
              >
                確認
              </button>
            </>
          }
        >
          <p>
            {existing
              ? 'すでに登録されている回答を上書きします。以前の内容には戻せません。よろしいですか？'
              : 'この内容で回答を送信します。よろしいですか？'}
          </p>
        </Modal>
      )}
      {showingRules && (
        <Modal
          title="イベントルール"
          wide
          onClose={() => setShowingRules(false)}
          actions={
            <button
              className="button primary"
              onClick={() => setShowingRules(false)}
            >
              確認しました
            </button>
          }
        >
          {rules ? (
            <p className="rules-description rules-modal-description">{rules}</p>
          ) : (
            <p className="muted">現在、ルール説明は登録されていません。</p>
          )}
        </Modal>
      )}
    </main>
  )
}
