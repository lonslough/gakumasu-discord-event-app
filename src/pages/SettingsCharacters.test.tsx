import { characterRoster } from '../lib/characters'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingsPage } from './SettingsPage'
import { copyDivisions } from '../lib/divisions'
import type { EventEdition } from '../types'

const mocks = vi.hoisted(() => ({ events: [] as EventEdition[], rpc: vi.fn(), fail: false, update: vi.fn() }))
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'admin' } } }) }))
vi.mock('../components/settings/PageImageSettings', () => ({ PageImageSettings: () => null, uploadPageImages: vi.fn() }))
vi.mock('../lib/supabase', () => ({ supabase: {
  rpc: (...args: unknown[]) => mocks.rpc(...args),
  from: () => ({
    select: () => ({ order: async () => ({ data: structuredClone(mocks.events), error: null }) }),
    update: (values: Partial<EventEdition>) => ({ eq: async (_: string, id: string) => {
      mocks.update(values)
      if (mocks.fail) return { error: new Error('failed') }
      Object.assign(mocks.events.find(e => e.id === id)!, values)
      return { error: null }
    } }),
  }),
} }))
const edition = (id: string, isActive = false): EventEdition => ({
  id, name: id, is_active: isActive, ranking_published: false, rules_description: '',
  submission_start_at: null, submission_end_at: null, page_images_path: null,
  character_options: [{ id: 'sena', name: '星南', shortName: '星南', enabled: true }, { id: 'tsubame', name: '燕', shortName: '燕', enabled: true }],
  created_at: id === 'newest' ? '2026-11-01' : '2026-10-01', updated_at: '', division_settings: copyDivisions(),
})
afterEach(cleanup)
beforeEach(() => {
  mocks.events = [edition('newest'), edition('active', true)]
  mocks.fail = false; mocks.update.mockReset()
  mocks.rpc.mockReset().mockResolvedValue({ data: {}, error: null })
})
describe('開催回のキャラクターモード', () => {
  it('新規モード切替は全員チェックと空2枠を毎回作る', async () => {
    render(<SettingsPage />); await screen.findByDisplayValue('無差別部門')
    fireEvent.click(screen.getByRole('radio', { name: '自由選択' }))
    expect(document.querySelectorAll('.character-check-grid input:checked')).toHaveLength(13)
    fireEvent.click(screen.getByRole('checkbox', { name: '花海 咲季' }))
    fireEvent.click(screen.getByRole('radio', { name: '2名指定' }))
    expect(screen.getByLabelText('キャラクター 1')).toHaveValue('')
    expect(screen.getByLabelText('キャラクター 2')).toHaveValue('')
    fireEvent.click(screen.getByRole('radio', { name: '自由選択' }))
    expect(document.querySelectorAll('.character-check-grid input:checked')).toHaveLength(13)
  })
  it('0名の保存は拒否し1名は名簿データとfreeを保存・再訪で復元', async () => {
    render(<SettingsPage />); await screen.findByDisplayValue('無差別部門')
    await waitFor(() => expect(screen.getByRole('button',{name:'設定を保存'})).toBeEnabled())
    fireEvent.click(screen.getByRole('radio', { name: '自由選択' }))
    document.querySelectorAll<HTMLInputElement>('.character-check-grid input').forEach(input => fireEvent.click(input))
    fireEvent.click(screen.getByRole('button',{name:'設定を保存'}))
    expect(await screen.findByText('対象キャラクターを1名以上選択してください。')).toBeInTheDocument()
    expect(mocks.update).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('checkbox', { name: '月村 手毬' }))
    fireEvent.click(screen.getByRole('button',{name:'設定を保存'}))
    await screen.findByText('設定を保存しました。')
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({ character_selection_mode:'free',character_options:[characterRoster[1]] }))
    cleanup();render(<SettingsPage />)
    await waitFor(()=>expect(screen.getByRole('radio',{name:'自由選択'})).toBeChecked())
    expect(document.querySelectorAll('.character-check-grid input:checked')).toHaveLength(1)
  })
  it('回答済みのキャラは除外不可、pairでも保存を拒否する', async () => {
    mocks.rpc.mockImplementation(async name => ({data:name==='get_event_character_usage'?{sena:1}:{},error:null}))
    render(<SettingsPage />); await screen.findByDisplayValue('無差別部門')
    await waitFor(() => expect(screen.getByRole('button',{name:'設定を保存'})).toBeEnabled())
    fireEvent.click(screen.getByRole('radio',{name:'自由選択'}))
    expect(screen.getByRole('checkbox',{name:/十王 星南/})).toBeDisabled()
    fireEvent.click(screen.getByRole('radio',{name:'2名指定'}))
    fireEvent.change(screen.getByLabelText('キャラクター 1'),{target:{value:'saki'}})
    fireEvent.change(screen.getByLabelText('キャラクター 2'),{target:{value:'temari'}})
    fireEvent.click(screen.getByRole('button',{name:'設定を保存'}))
    await waitFor(()=>expect(document.querySelector('.notice.error')).toHaveTextContent('回答済みのキャラクターは対象から外せません。'))
    expect(mocks.update).not.toHaveBeenCalled()
  })
  it('件数の取得失敗時は保存不可で、保存失敗はチェックを保持する', async () => {
    mocks.rpc.mockImplementation(async name=>({data:{},error:name==='get_event_character_usage'?new Error('failed'):null}))
    render(<SettingsPage />);await screen.findByDisplayValue('無差別部門')
    expect(screen.getByRole('button',{name:'設定を保存'})).toBeDisabled()
    cleanup();mocks.rpc.mockResolvedValue({data:{},error:null});mocks.fail=true;render(<SettingsPage />)
    await screen.findByDisplayValue('無差別部門')
    await waitFor(()=>expect(screen.getByRole('button',{name:'設定を保存'})).toBeEnabled())
    fireEvent.click(screen.getByRole('radio',{name:'自由選択'}))
    fireEvent.click(screen.getByRole('checkbox',{name:'花海 咲季'}))
    fireEvent.click(screen.getByRole('button',{name:'設定を保存'}))
    await screen.findByText('設定の保存に失敗しました。')
    expect(screen.getByRole('radio',{name:'自由選択'})).toBeChecked()
    expect(document.querySelectorAll('.character-check-grid input:checked')).toHaveLength(12)
  })
})

describe('開催回の表彰対象順位', () => {
  it('Nを保存して再訪で復元し、空欄はnullとして保存する', async () => {
    render(<SettingsPage />)
    const input = await screen.findByLabelText(/表彰対象順位/)
    expect(input).toHaveValue(3)
    await waitFor(() => expect(screen.getByRole('button',{name:'設定を保存'})).toBeEnabled())
    fireEvent.change(input,{target:{value:'100'}})
    fireEvent.click(screen.getByRole('button',{name:'設定を保存'}))
    await screen.findByText('設定を保存しました。')
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({award_rank_limit:100}))
    cleanup();render(<SettingsPage />)
    await waitFor(()=>expect(screen.getByLabelText(/表彰対象順位/)).toHaveValue(100))
    await waitFor(() => expect(screen.getByRole('button',{name:'設定を保存'})).toBeEnabled())
    fireEvent.change(screen.getByLabelText(/表彰対象順位/),{target:{value:''}})
    fireEvent.click(screen.getByRole('button',{name:'設定を保存'}))
    await screen.findByText('設定を保存しました。')
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({award_rank_limit:null}))
  })
  it.each(['0','-1','1.5','101'])('無効なN=%sを保存しない', async value => {
    render(<SettingsPage />)
    const input = await screen.findByLabelText(/表彰対象順位/)
    await waitFor(() => expect(screen.getByRole('button',{name:'設定を保存'})).toBeEnabled())
    fireEvent.change(input,{target:{value}})
    fireEvent.submit(screen.getByRole('button',{name:'設定を保存'}).closest('form')!)
    expect(await screen.findByText('表彰対象順位は1〜100の整数で入力してください。')).toBeInTheDocument()
    expect(mocks.update).not.toHaveBeenCalled()
    expect(input).toHaveValue(Number(value))
  })
  it.each([7, null])('新規は最新回のN=%sを継承し未保存変更は回切替で破棄', async limit => {
    mocks.events[0].award_rank_limit=limit
    mocks.events[1].award_rank_limit=2
    render(<SettingsPage />)
    const select=await screen.findByLabelText('編集する開催回')
    await waitFor(()=>expect(screen.getByLabelText(/表彰対象順位/)).toHaveValue(2))
    fireEvent.change(screen.getByLabelText(/表彰対象順位/),{target:{value:'9'}})
    fireEvent.change(select,{target:{value:'__new__'}})
    await waitFor(()=>expect(screen.getByLabelText(/表彰対象順位/)).toHaveValue(limit))
    fireEvent.change(select,{target:{value:'active'}})
    await waitFor(()=>expect(screen.getByLabelText(/表彰対象順位/)).toHaveValue(2))
  })
})
