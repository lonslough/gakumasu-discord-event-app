// In-memory adapter. No backend, browser storage, cookies or service workers.
import { copyDivisions, divisionError, normalizeDivisions, divisionIds, requiresDivisionProof } from './divisions'
let settingsScenario = 'normal'
export const getMockSettingsScenario = () => settingsScenario
export const setMockSettingsScenario = (value: string) => { settingsScenario = value }
import { characterRoster, allCharactersIncluded, unspecifiedCharacterId, isCharacterRankEligible } from './characters'
import { cacheLocalPageImagesFromStorage } from './localPageImages'
import { rankedByCategoryAndDivision } from './ranking'
export type MockEntryScenario = 'normal' | 'score' | 'zero' | 'hundred' | 'shortage' | 'empty' | 'pending' | 'invalid' | 'no-score' | 'loading' | 'error' | 'before' | 'after'
let entryScenario: MockEntryScenario = 'normal'
export const getMockEntryScenario = () => entryScenario
export function setMockEntryScenario(value: MockEntryScenario) { entryScenario = value }
export type MockRankingScenario = 'normal' | 'events-error' | 'ranking-error' | 'loading'
let rankingScenario: MockRankingScenario = 'normal'
export const getMockRankingScenario = () => rankingScenario
export function setMockRankingScenario(value: MockRankingScenario) { rankingScenario = value }
const now = () => new Date().toISOString()
const stamp = '2026-10-01T09:00:00+09:00'
export const isConfigured = true
export const mockUsers = Array.from({length:6},(_,i)=>({id:i===5?'admin':'user'+(i+1),user_id:i===5?'admin':'user'+(i+1),role:i===5?'admin':'user',created_at:stamp,updated_at:stamp}))
// Six editions, each with a distinct pair of characters.
const editionSeeds = [
 { id: 'current', number: 6, date: '2026-10-01T09:00:00+09:00', characters: ['sena', 'tsubame'] },
 { id: 'past', number: 5, date: '2026-09-01T09:00:00+09:00', characters: ['saki', 'temari'] },
 { id: 'past-2', number: 4, date: '2026-08-01T09:00:00+09:00', characters: ['kotone', 'mao'] },
 { id: 'past-3', number: 3, date: '2026-07-01T09:00:00+09:00', characters: ['lilja', 'china'] },
 { id: 'past-4', number: 2, date: '2026-06-01T09:00:00+09:00', characters: ['sumika', 'hiro'] },
 { id: 'past-5', number: 1, date: '2026-05-01T09:00:00+09:00', characters: ['rinami', 'ume'] },
]
const events = editionSeeds.map((seed, i) => ({
 id: seed.id, name: '第' + seed.number + '回 強化月間',
 rules_description: '対象キャラクターを育成して結果を提出してください。\n一般・スイッチOFF・初心者のいずれかの部門に応募できます。',
 submission_start_at: null, submission_end_at: null,
 award_rank_limit: 3,
 division_settings: copyDivisions(),
 character_options: seed.characters.map(id => structuredClone(characterRoster.find(character => character.id === id))),
 page_images_path: seed.id + '/page-images.zip', is_active: i === 0, ranking_published: false,
 created_at: seed.date, updated_at: seed.date,
}))
// A dormant review fixture: activate from settings to inspect sole-division selection.
events.push({ ...structuredClone(events[0]), id: 'single-division-review', name: 'モック確認：1部門',
 division_settings: { open: copyDivisions().open }, is_active: false, ranking_published: false,
 created_at: '2026-04-01T00:00:00+09:00', updated_at: stamp, review_only: true })
const submissions = [0,1,2,3].map((i)=>({id:'submission'+i,event_id:'current',user_id:'user'+(i+1),discord_username:['星南推し','つばめP','新人プロデューサー','星々のきらめき'][i],producer_name:'プロデューサー'+(i+1),category:i%2?'tsubame':'sena',entry_division:['open','switch_off','beginner','open'][i],score_image_path:'sample-score',deck_image_path:null,beginner_proof_image_path:i===2?'sample-proof':null,login_days_proof_image_path:i===2?'sample-days':null,created_at:stamp,updated_at:stamp}))

const reviews = [{submission_id:'submission0',confirmed_score:25300,verification_status:'verified',admin_note:'確認済み',verified_at:stamp,verified_by:'admin',updated_at:stamp},{submission_id:'submission1',confirmed_score:22100,verification_status:'verified',admin_note:'',verified_at:stamp,verified_by:'admin',updated_at:stamp},{submission_id:'submission3',confirmed_score:null,verification_status:'invalid',admin_note:'画像を確認してください',verified_at:null,verified_by:null,updated_at:stamp}]
// v6: keep six accounts and four current answers; user4 is user1's higher-ranked peer.
submissions[3].category = 'sena'
Object.assign(reviews[2], { confirmed_score: 28000, verification_status: 'verified', admin_note: '', verified_at: stamp, verified_by: 'admin' })
// Past answers follow the characters and dates of their edition.
for (const event of events.filter(event => !event.is_active && !event.review_only)) {
 for (let i = 0; i < 2; i++) {
  const id = 'submission-' + event.id + '-' + (i + 1)
  submissions.push({ ...submissions[i], id, event_id: event.id,
   category: event.character_options[i].id, created_at: event.created_at, updated_at: event.created_at })
  reviews.push({ submission_id: id, confirmed_score: 15000 + editionSeeds.find(seed => seed.id === event.id).number * 1000 + i * 500,
   verification_status: 'verified', admin_note: '', verified_at: event.created_at, verified_by: 'admin', updated_at: event.created_at })
 }
}

// v9: user1's history demonstrates 2nd, 1st (zero points), 3rd, 4th,
// pending and missing review. All editions remain unpublished initially.
reviews.find(r => r.submission_id === 'submission-past-1').confirmed_score = 0
for (const [eventId, peerCount] of [['past-2', 2], ['past-3', 3]]) {
 const mine = submissions.find(s => s.event_id === eventId && s.user_id === 'user1')
 for (let i = 0; i < peerCount; i++) {
  const userId = 'user' + (i + 2)
  let peer = submissions.find(s => s.event_id === eventId && s.user_id === userId)
  if (!peer) {
   peer = {...mine, id: 'submission-' + eventId + '-peer-' + userId, user_id: userId,
    discord_username: '順位確認サンプル' + (i + 1), producer_name: 'プロデューサー' + (i + 2)}
   submissions.push(peer)
  }
  peer.category = mine.category
  peer.entry_division = mine.entry_division
  let review = reviews.find(r => r.submission_id === peer.id)
  if (!review) {
   review = {...reviews[0], submission_id: peer.id}
   reviews.push(review)
  }
  Object.assign(review, {verification_status: 'verified', confirmed_score: 30000 + i * 1000})
 }
}
Object.assign(reviews.find(r => r.submission_id === 'submission-past-4-1'), {verification_status: 'pending', confirmed_score: null})
Object.assign(reviews.find(r => r.submission_id === 'submission-past-4-2'), {verification_status: 'invalid', confirmed_score: null})
reviews.splice(reviews.findIndex(r => r.submission_id === 'submission-past-5-1'), 1)
reviews.find(r => r.submission_id === 'submission-past-5-2').confirmed_score = null

// v14: dormant fixture for joint character rankings and selection review.
events.push({...structuredClone(events[0]), id:'free-character-review', name:'モック確認：自由選択・合同順位',
 character_selection_mode:'free', character_options:structuredClone(characterRoster), is_active:false,
 ranking_published:false, created_at:'2026-03-01T00:00:00+09:00', review_only:true})
for(let i=0;i<11;i++) {
 const id='free-review-'+i
 submissions.push({...structuredClone(submissions[0]), id, event_id:'free-character-review', user_id:i===1?'user1':i===0?'user2':'mock-free-peer-'+i,
  discord_username:i===1?'星南推し':'合同サンプル'+(i+1), producer_name:'合同プロデューサー'+(i+1),
  category:i===0 || i===2 ? unspecifiedCharacterId : characterRoster[i].id, entry_division:'open'})
 reviews.push({...structuredClone(reviews[0]), submission_id:id, confirmed_score:30000-i*1000, verification_status:'verified'})
}

// v17: inactive sample to verify that cutoff aggregation is not capped at ten.
events.push({...structuredClone(events[0]), id:'award-rank-review', name:'モック確認：100位',
 character_selection_mode:'free', character_options:structuredClone(characterRoster), award_rank_limit:100,
 is_active:false, ranking_published:false, created_at:'2026-02-01T00:00:00+09:00', review_only:true})
for(let i=0;i<100;i++) {
 const id='award-review-'+i
 submissions.push({...structuredClone(submissions[0]), id, event_id:'award-rank-review',
  user_id:i===99?'user1':'mock-award-peer-'+i, discord_username:i===99?'星南推し':'入賞ラインサンプル'+(i+1),
  producer_name:'サンプルP'+(i+1), category:unspecifiedCharacterId})
 reviews.push({...structuredClone(reviews[0]), submission_id:id, confirmed_score:111000-i*1000})
}

function submissionHistory() {
 return submissions.filter(s => s.user_id === session.user.id).map(s => {
  const e = events.find(e => e.id === s.event_id)
  const r = reviews.find(r => r.submission_id === s.id)
  const rows = submissions.filter(row => row.event_id === e.id)
   .map(row => ({...row, review: reviews.find(review => review.submission_id === row.id) ?? null}))
  const index = isCharacterRankEligible(e.character_selection_mode, e.character_options, s.category)
   ? rankedByCategoryAndDivision(rows.filter(row => isCharacterRankEligible(e.character_selection_mode, e.character_options, row.category)), e.character_selection_mode === 'free' ? null : s.category, s.entry_division).findIndex(row => row.id === s.id) : -1
  const {user_id, ...entry} = s
  return {...entry, award_rank_limit: e.award_rank_limit, character_selection_mode: e.character_selection_mode ?? 'pair', event_name: e.name, division_settings: e.division_settings, is_active: e.is_active, character_options: e.character_options,
   verification_status: r?.verification_status ?? 'pending',
   confirmed_score: r?.verification_status === 'verified' ? r.confirmed_score : null,
   rank: index < 0 ? null : index + 1}
 }).sort((a, b) => {
  const eventA = events.find(e => e.id === a.event_id), eventB = events.find(e => e.id === b.event_id)
  return eventB.created_at.localeCompare(eventA.created_at) || eventB.id.localeCompare(eventA.id)
 })
}

const tables = {profiles:mockUsers,event_editions:events,submissions,submission_reviews:reviews}
const blobs = new Map()
export function seedMockBlob(path, blob) { blobs.set(path,blob) }
let session = null
const listeners = new Set()
const ok = data => ({data:structuredClone(data),error:null})
const denied = () => ({data:null,error:new Error('mock_permission_denied')})
const admin = () => mockUsers.find(u=>u.id===session?.user.id)?.role==='admin'
function entryPeriod(event) {
 const time = Date.now()
 const start = entryScenario === 'before' ? new Date(time + 3_600_000).toISOString() : event.submission_start_at
 const end = entryScenario === 'after' ? new Date(time - 3_600_000).toISOString() : event.submission_end_at
 return { submission_start_at: start, submission_end_at: end, accepting_submissions: Boolean(event.is_active && (!start || time >= Date.parse(start)) && (!end || time <= Date.parse(end))) }
}
function myAwardLine(eventId) {
 const event = events.find(event => event.id === eventId)
 if (!event || !entryPeriod(event).accepting_submissions) return ok({ status: 'closed', score: null })
 const mine = submissions.find(row => row.event_id === eventId && row.user_id === session.user.id)
 if (event.award_rank_limit === null || !mine || !isCharacterRankEligible(event.character_selection_mode, event.character_options, mine.category)) return ok({ status: 'hidden', score: null })
 if (entryScenario === 'loading') return new Promise(() => {})
 if (entryScenario === 'error') return { data: null, error: new Error('mock_award_line_failed') }
 if (entryScenario === 'shortage') return ok({ status: 'score', score: 25300 })
 if (entryScenario === 'empty') return ok({ status: 'empty', score: null })
 if (entryScenario === 'zero') return ok({ status: 'score', score: 0 })
 if (entryScenario === 'hundred') return ok({ status: 'score', score: 12000 })
 if (['score', 'pending', 'invalid', 'no-score'].includes(entryScenario)) return ok({ status: 'score', score: 25300 })
 const rows = submissions.filter(row => row.event_id === eventId).map(row => ({ ...row, review: reviews.find(review => review.submission_id === row.id) ?? null }))
 const ranking = rankedByCategoryAndDivision(rows.filter(row => isCharacterRankEligible(event.character_selection_mode, event.character_options, row.category)), event.character_selection_mode === 'free' ? null : mine.category, mine.entry_division)
 const line = ranking[Math.min(event.award_rank_limit, ranking.length) - 1]
 return line ? ok({ status: 'score', score: line.review.confirmed_score }) : ok({ status: 'empty', score: null })
}
function query(table) {
 const filters=[]; let operation='select', values, single=false, ordering
 const q={select(){return q},eq(key,value){filters.push([key,value]);return q},order(key,opts){ordering=[key,opts];return q},single(){single=true;return q},maybeSingle(){single=true;return q},insert(v){operation='insert';values=v;return q},update(v){operation='update';values=v;return q},upsert(v){operation='upsert';values=v;return q},then(resolve,reject){return Promise.resolve().then(async ()=>{
 if(!session) return denied()
 if(table==='profiles'&&!admin()&&filters.some(([k,v])=>k==='id'&&v!==session.user.id)) return denied()
 if(['event_editions','submission_reviews','profiles'].includes(table)&&operation!=='select'&&!admin()) return denied()
 let rows=tables[table]; if(!rows) return {data:null,error:new Error('unknown_table')}
 let matched=rows.filter(r=>filters.every(([k,v])=>r[k]===v))
 if(table==='event_editions'&&settingsScenario==='empty') matched=matched.filter(r=>!r.review_only&&!editionSeeds.some(seed=>seed.id===r.id))
 if(operation!=='select') {
 if(table==='event_editions') {
  if(Object.hasOwn(values,'award_rank_limit') && values.award_rank_limit !== null && (!Number.isInteger(values.award_rank_limit) || values.award_rank_limit < 1 || values.award_rank_limit > 100)) return {data:null,error:new Error('invalid_award_rank_limit')}
  if(settingsScenario==='save-error') { await new Promise(resolve => setTimeout(resolve, 600)); return {data:null,error:new Error('mock_save_failed')} }
  if(values.character_options) {
   const ids=values.character_options.map(c=>c.id), mode=values.character_selection_mode ?? matched[0]?.character_selection_mode ?? 'pair'
   if((mode==='pair' && ids.length!==2) || !ids.length || ids.length>13 || new Set(ids).size!==ids.length || ids.some(id=>!characterRoster.some(c=>c.id===id))) return {data:null,error:new Error('invalid_characters')}
   if(operation === 'update' && matched.some(prior=>submissions.some(answer=>answer.event_id===prior.id && answer.category!==unspecifiedCharacterId && !ids.includes(answer.category)))) return {data:null,error:new Error('answered_character_locked')}
  }
  if(values.division_settings) {
   if(divisionError(normalizeDivisions(values.division_settings))) return {data:null,error:new Error('invalid_divisions')}
   for(const prior of operation==='update'?matched:[]) {
    for(const answer of submissions.filter(s=>s.event_id===prior.id)) {
     const id=answer.entry_division
     if(!Object.hasOwn(values.division_settings,id) || values.division_settings[id].requiresProof!==prior.division_settings[id]?.requiresProof)
      return {data:null,error:new Error('answered_division_locked')}
    }
   }
  }
 }
 if(table==='submissions') {
 if(values.user_id!==session.user.id) return denied()
 const event=events.find(e=>e.id===values.event_id), time=Date.now()
 if(!event?.is_active||(event.submission_start_at&&time<Date.parse(event.submission_start_at))||(event.submission_end_at&&time>Date.parse(event.submission_end_at))) return {data:null,error:new Error('closed')}
 }
 const batch=Array.isArray(values)?values:[values]; matched=[]
 for(const v of batch) {
 let existing=operation==='update'?rows.find(r=>filters.every(([k,x])=>r[k]===x)):operation==='upsert'?rows.find(r=>table==='submissions'?r.event_id===v.event_id&&r.user_id===v.user_id:r.submission_id===v.submission_id):null
 if(table==='submissions') {
  const event=events.find(e=>e.id===v.event_id)
  if(allCharactersIncluded(event.character_selection_mode,event.character_options)) v.category=unspecifiedCharacterId
  else if(!event.character_options.some(c=>c.enabled && c.id===v.category)) return {data:null,error:new Error('unknown_character')}
  if(!Object.hasOwn(event.division_settings,v.entry_division)) return {data:null,error:new Error('unknown_division')}
  if(existing&&existing.entry_division!==v.entry_division) return {data:null,error:new Error('division_immutable')}
  if(requiresDivisionProof(event.division_settings,v.entry_division)&&(!v.beginner_proof_image_path||!v.login_days_proof_image_path)) return {data:null,error:new Error('proof_required')}
 }
 // Image replacement is allowed regardless of review status. Result changes need a new review.
 if(table==='submissions'&&existing) { const review=reviews.find(r=>r.submission_id===existing.id); if(review&&['category','score_image_path','deck_image_path'].some(k=>existing[k]!==v[k])) Object.assign(review,{verification_status:'pending',confirmed_score:null,verified_at:null,verified_by:null}) }
 if(existing) Object.assign(existing,structuredClone(v),{updated_at:now()}); else { existing={id:crypto.randomUUID(),created_at:now(),updated_at:now(),is_active:false,ranking_published:false,award_rank_limit:3,page_images_path:null,...structuredClone(v)}; rows.push(existing) }; matched.push(existing)
 }
 }
 if(table==='submissions'&&!admin()) matched=matched.filter(r=>r.user_id===session.user.id)
 if(table==='profiles'&&!admin()) matched=matched.filter(r=>r.id===session.user.id)
 if(ordering) { const [k,o]=ordering; matched=[...matched].sort((a,b)=>String(a[k]).localeCompare(String(b[k]))*(o?.ascending===false?-1:1)) }
 return ok(single?matched[0]??null:matched)
 }).then(resolve,reject)} }
 return q
}
export const supabase = {
 from:query,
 auth:{async getSession(){return {data:{session}}},onAuthStateChange(callback){listeners.add(callback);return {data:{subscription:{unsubscribe:()=>listeners.delete(callback)}}}},async signInWithPassword({email}){const user=mockUsers.find(u=>u.user_id===email);if(!user)return denied();session={user:{id:user.id}};listeners.forEach(fn=>fn('SIGNED_IN',session));return ok(null)},async signOut(){session=null;listeners.forEach(fn=>fn('SIGNED_OUT',null));return ok(null)}},
 async rpc(name,args={}) {
 if(!session)return denied()
 const active=events.find(e=>e.is_active)
 if(name==='list_public_ranking_events') {
  if(rankingScenario==='loading') return new Promise(() => {})
  if(rankingScenario==='events-error') return {data:null,error:new Error('mock_ranking_events_failed')}
  return ok(events.filter(e=>e.ranking_published).sort((a,b)=>b.created_at.localeCompare(a.created_at)).map(e=>({id:e.id,name:e.name,is_active:e.is_active,award_rank_limit:e.award_rank_limit,character_options:e.character_options,character_selection_mode:e.character_selection_mode ?? 'pair',division_settings:e.division_settings,created_at:e.created_at})))
 }
 if(name==='get_public_rankings') {
  if(rankingScenario==='ranking-error') return {data:null,error:new Error('mock_ranking_failed')}
  const event=events.find(e=>e.id===args.p_event_id&&e.ranking_published)
  if(!event)return denied()
  const rows=submissions.filter(s=>s.event_id===event.id).map(s=>({...s,review:reviews.find(r=>r.submission_id===s.id)??null}))
  return ok((event.character_selection_mode === 'free' ? [{id:null}] : event.character_options).flatMap(c=>divisionIds(event.division_settings).flatMap(division=>rankedByCategoryAndDivision(rows.filter(row=>isCharacterRankEligible(event.character_selection_mode,event.character_options,row.category)),c.id,division).slice(0,10).map((row,index)=>({category:row.category,entry_division:division,rank:index+1,discord_username:row.discord_username,producer_name:row.producer_name,confirmed_score:row.review.confirmed_score})))))
 }
 if(name==='get_event_settings') return active ? ok({...active,...entryPeriod(active),event_id:active.id,event_name:active.name,server_now:now()}) : ok(null)
 if(name==='get_my_award_line') return myAwardLine(args.p_event_id)
 if(name==='list_my_submission_history') return ok(submissionHistory())
 if(!admin()) return denied()
 if(name==='get_event_character_usage') {
  if(settingsScenario==='usage-error') return {data:null,error:new Error('mock_usage_failed')}
  if(!events.some(e=>e.id===args.p_event_id)) return denied()
  return ok(Object.fromEntries(characterRoster.map(c=>[c.id,submissions.filter(s=>s.event_id===args.p_event_id&&s.category===c.id).length])))
 }
 if(name==='get_event_division_usage') {
  if(settingsScenario==='usage-error') return {data:null,error:new Error('mock_usage_failed')}
  const event=events.find(e=>e.id===args.p_event_id)
  if(!event) return denied()
  return ok(Object.fromEntries(divisionIds(event.division_settings).map(id=>[id,submissions.filter(s=>s.event_id===event.id&&s.entry_division===id).length])))
 }
 if(name==='count_registered_users') return ok(mockUsers.filter(u=>u.role==='user').length)
 if(name==='list_admin_submissions') return ok(submissions.filter(s=>s.event_id===args.p_event_id).map(s=>({...s,profile:{user_id:mockUsers.find(u=>u.id===s.user_id)?.user_id ?? s.user_id},review:reviews.find(r=>r.submission_id===s.id)??null})))
 if(name==='list_user_summaries') return ok(mockUsers.map(u=>({...u,has_submission:submissions.some(s=>s.user_id===u.id),last_submitted_at:submissions.filter(s=>s.user_id===u.id).sort((a,b)=>b.updated_at.localeCompare(a.updated_at))[0]?.updated_at??null})))
 if(name==='set_active_event')return activate(args.p_event_id)
 return {data:null,error:new Error('unknown_rpc')}
 },
 functions:{async invoke(name,{body}){if(!admin())return denied();if(name==='activate-event')return activate(body.eventId);if(!['create-user','reset-user-password'].includes(name))return {data:null,error:new Error('unknown_function')};let user=mockUsers.find(u=>u.user_id===body.userId);if(name==='create-user'&&user)return ok({status:'already_exists',userId:body.userId});if(!user){user={id:crypto.randomUUID(),user_id:body.userId,role:'user',created_at:now(),updated_at:now()};mockUsers.push(user)}return ok({status:'created',userId:user.user_id,password:'MOCK-PASSWORD'})}},
 storage:{from(bucket){return {async upload(path,blob){if(!session||(bucket==='page-images'&&!admin()))return denied();blobs.set(bucket+'/'+path,blob);return ok({path})},async download(path){const key=blobs.has(bucket+'/'+path)?bucket+'/'+path:path; const blob=blobs.get(key);return blob?{data:blob,error:null}:{data:null,error:new Error('image_missing')}},async remove(paths){paths.forEach(p=>blobs.delete(bucket+'/'+p));return ok(null)}}}}
}
async function activate(id) {const event=events.find(e=>e.id===id);if(!event?.page_images_path)return {data:null,error:new Error('images_required')};await cacheLocalPageImagesFromStorage(event.page_images_path);events.forEach(e=>e.is_active=e.id===id);return ok(null)}
