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
