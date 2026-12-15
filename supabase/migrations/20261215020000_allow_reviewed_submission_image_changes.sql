-- Participants may replace their evidence regardless of review status.
-- Result-image changes still reset review through reset_review_on_submission_change.
-- Ownership, submission periods, immutable divisions, and Storage policies stay enforced.
drop trigger if exists reject_reviewed_submission_image_change on public.submissions;
drop function if exists public.reject_reviewed_submission_image_change();
