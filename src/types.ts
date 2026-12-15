export type Role = 'user' | 'admin'
export type Category = string

export interface CharacterOption {
  id: string
  name: string
  shortName: string
  enabled: boolean
}

export type DivisionSettings = Record<EntryDivision, { name: string; description: string; eligibility?: string; requiresProof: boolean; order?: number }>

export interface EventSettings {
  event_id: string
  event_name: string
  rules_description: string
  submission_start_at: string | null
  submission_end_at: string | null
  server_now: string
  accepting_submissions: boolean
  award_rank_limit?: number | null
  division_settings?: DivisionSettings
  character_selection_mode?: 'pair' | 'free'
  character_options: CharacterOption[]
}

export interface EventEdition {
  id: string
  name: string
  rules_description: string
  submission_start_at: string | null
  submission_end_at: string | null
  award_rank_limit?: number | null
  division_settings?: DivisionSettings
  character_selection_mode?: 'pair' | 'free'
  character_options: CharacterOption[]
  page_images_path: string | null
  is_active: boolean
  ranking_published: boolean
  created_at: string
  updated_at: string
}
export type EntryDivision = string

export type PublicRankingEvent = Pick<EventEdition, 'id' | 'name' | 'is_active' | 'character_selection_mode' | 'character_options' | 'division_settings' | 'award_rank_limit' | 'created_at'>

export interface PublicRankingEntry {
  category: Category
  entry_division: EntryDivision
  rank: number
  discord_username: string
  producer_name: string
  confirmed_score: number
}
export type VerificationStatus = 'pending' | 'verified' | 'invalid'

export interface Profile {
  id: string
  user_id: string
  role: Role
  created_at: string
  updated_at: string
}

export interface Submission {
  id: string
  event_id: string
  user_id: string
  discord_username: string
  producer_name: string
  category: Category
  entry_division: EntryDivision
  score_image_path: string | null
  deck_image_path: string | null
  beginner_proof_image_path: string | null
  login_days_proof_image_path: string | null
  created_at: string
  updated_at: string
}

export interface Review {
  submission_id: string
  confirmed_score: number | null
  verification_status: VerificationStatus
  admin_note: string
  verified_at: string | null
  verified_by: string | null
  updated_at: string
}

export interface SubmissionHistory extends Omit<Submission, 'user_id'> {
  rank: number | null
  event_name: string
  is_active: boolean
  award_rank_limit?: number | null
  division_settings?: DivisionSettings
  character_selection_mode?: 'pair' | 'free'
  character_options: CharacterOption[]
  verification_status: VerificationStatus
  confirmed_score: number | null
}

export interface AdminSubmission extends Submission {
  profile: Pick<Profile, 'user_id'>
  review: Review | null
}

export interface UserSummary extends Profile {
  has_submission: boolean
  last_submitted_at: string | null
}
