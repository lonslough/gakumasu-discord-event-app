begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

insert into auth.users(id,email) values
 ('bc000000-0000-0000-0000-000000000001','image-self@app.invalid'),
 ('bc000000-0000-0000-0000-000000000002','image-other@app.invalid'),
 ('bc000000-0000-0000-0000-000000000003','image-admin@app.invalid');
insert into public.profiles(id,user_id,role) values
 ('bc000000-0000-0000-0000-000000000001','image-self','user'),
 ('bc000000-0000-0000-0000-000000000002','image-other','user'),
 ('bc000000-0000-0000-0000-000000000003','image-admin','admin');
update public.event_editions set is_active=false where is_active;
insert into public.event_editions(id,name,character_options,is_active) values
 ('bc000000-0000-0000-0001-000000000001','Image replacement fixture',
  '[{"id":"sena","name":"星南"},{"id":"tsubame","name":"燕"}]',true);
insert into public.submissions(id,event_id,user_id,discord_username,producer_name,category,entry_division,
 score_image_path,deck_image_path,beginner_proof_image_path,login_days_proof_image_path) values
 ('bc000000-0000-0000-0002-000000000001','bc000000-0000-0000-0001-000000000001',
  'bc000000-0000-0000-0000-000000000001','Self','P','sena','beginner',
  'bc000000-0000-0000-0000-000000000001/score/original.jpg',
  'bc000000-0000-0000-0000-000000000001/deck/original.jpg',
  'bc000000-0000-0000-0000-000000000001/beginner-proof/original.jpg',
  'bc000000-0000-0000-0000-000000000001/login-days-proof/original.jpg');

-- Exercise the same event_id/user_id upsert used by the browser, as authenticated owner.
create function pg_temp.check_replacement(status text, image_column text) returns setof text
language plpgsql as $$
declare
 prefix text := 'bc000000-0000-0000-0000-000000000001/';
 replacement text;
 saved public.submission_reviews;
 label text := status || ' ' || image_column;
begin
 replacement := prefix || case image_column
  when 'score_image_path' then 'score'
  when 'deck_image_path' then 'deck'
  when 'beginner_proof_image_path' then 'beginner-proof'
  else 'login-days-proof' end || '/' || status || '.jpg';
 insert into public.submission_reviews(submission_id,verification_status,confirmed_score,verified_at,verified_by,admin_note)
 values ('bc000000-0000-0000-0002-000000000001',status,12345,now(),
  'bc000000-0000-0000-0000-000000000003','Keep admin note')
 on conflict(submission_id) do update set verification_status=excluded.verification_status,
  confirmed_score=excluded.confirmed_score,verified_at=excluded.verified_at,
  verified_by=excluded.verified_by,admin_note=excluded.admin_note;
 perform set_config('request.jwt.claim.sub','bc000000-0000-0000-0000-000000000001',true);
 set local role authenticated;
 return next lives_ok(format($query$
  insert into public.submissions(event_id,user_id,discord_username,producer_name,category,entry_division,
    score_image_path,deck_image_path,beginner_proof_image_path,login_days_proof_image_path)
  select event_id,user_id,discord_username,producer_name,category,entry_division,
    score_image_path,deck_image_path,beginner_proof_image_path,login_days_proof_image_path
  from public.submissions where id='bc000000-0000-0000-0002-000000000001'
  on conflict(event_id,user_id) do update set %I=%L
 $query$,image_column,replacement),label || ' owner upsert succeeds');
 reset role;
 return next is((select to_jsonb(s)->>image_column from public.submissions s
  where id='bc000000-0000-0000-0002-000000000001'),replacement,label || ' path saved');
 select * into saved from public.submission_reviews where submission_id='bc000000-0000-0000-0002-000000000001';
 return next is(saved.verification_status,
  case when image_column in ('score_image_path','deck_image_path') then 'pending' else status end,
  label || ' review status');
 return next is(saved.confirmed_score,
  case when image_column in ('score_image_path','deck_image_path') then null::bigint else 12345::bigint end,
  label || ' confirmed score');
 return next ok(case when image_column in ('score_image_path','deck_image_path')
  then saved.verified_at is null and saved.verified_by is null
  else saved.verified_at is not null and saved.verified_by='bc000000-0000-0000-0000-000000000003'::uuid end,
  label || ' verifier metadata');
 return next is(saved.admin_note,'Keep admin note',label || ' admin note retained');
end;
$$;
select pg_temp.check_replacement(status, image_column)
from unnest(array['pending','verified','invalid']) status
cross join unnest(array['score_image_path','deck_image_path','beginner_proof_image_path','login_days_proof_image_path']) image_column;

-- Saving unchanged evidence and changing a name must not discard a completed review.
update public.submission_reviews set verification_status='verified',confirmed_score=12345
where submission_id='bc000000-0000-0000-0002-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','bc000000-0000-0000-0000-000000000001',true);
select lives_ok($$update public.submissions set score_image_path=score_image_path,deck_image_path=deck_image_path,
 discord_username='Renamed' where id='bc000000-0000-0000-0002-000000000001'$$,'unchanged images and name save succeeds');
select throws_ok($$update public.submissions set entry_division='open' where id='bc000000-0000-0000-0002-000000000001'$$,
 'P0001','entry division cannot be changed after submission','division remains immutable');
select throws_ok($$update public.submissions set score_image_path='bc000000-0000-0000-0000-000000000002/score/foreign.jpg'
 where id='bc000000-0000-0000-0002-000000000001'$$,'23514',null,'foreign image path rejected');
select throws_ok($$update public.submissions set login_days_proof_image_path=null
 where id='bc000000-0000-0000-0002-000000000001'$$,'23514','division requires both proof images','required evidence remains mandatory');
select set_config('request.jwt.claim.sub','bc000000-0000-0000-0000-000000000002',true);
update public.submissions set producer_name='Other user mutation' where id='bc000000-0000-0000-0002-000000000001';
reset role;
select is((select producer_name from public.submissions where id='bc000000-0000-0000-0002-000000000001'),'P','other user cannot update answer');
select is((select verification_status from public.submission_reviews where submission_id='bc000000-0000-0000-0002-000000000001'),'verified','unchanged evidence preserves review');
select is((select confirmed_score from public.submission_reviews where submission_id='bc000000-0000-0000-0002-000000000001'),12345::bigint,'unchanged evidence preserves score');

-- Legacy two-image answers can be converted to the current single result image.
set local role authenticated;
select set_config('request.jwt.claim.sub','bc000000-0000-0000-0000-000000000001',true);
select lives_ok($$update public.submissions set deck_image_path=null where id='bc000000-0000-0000-0002-000000000001'$$,'reviewed legacy deck can be cleared');
reset role;
select is((select verification_status from public.submission_reviews where submission_id='bc000000-0000-0000-0002-000000000001'),'pending','legacy conversion resets review');
delete from public.submission_reviews where submission_id='bc000000-0000-0000-0002-000000000001';
set local role authenticated;
select lives_ok($$update public.submissions set score_image_path='bc000000-0000-0000-0000-000000000001/score/no-review.jpg'
 where id='bc000000-0000-0000-0002-000000000001'$$,'answer without a review can replace images');
reset role;

update public.event_editions set submission_end_at=now()-interval '1 second'
where id='bc000000-0000-0000-0001-000000000001';
set local role authenticated;
select throws_ok($$update public.submissions set score_image_path='bc000000-0000-0000-0000-000000000001/score/closed.jpg'
 where id='bc000000-0000-0000-0002-000000000001'$$,'P0001','submission period is closed','closed period still rejected');
reset role;
update public.event_editions set submission_end_at=null,submission_start_at=now()+interval '1 day'
where id='bc000000-0000-0000-0001-000000000001';
set local role authenticated;
select throws_ok($$update public.submissions set producer_name='Before opening'
 where id='bc000000-0000-0000-0002-000000000001'$$,'P0001','submission period is closed','before opening still rejected');
reset role;
update public.event_editions set submission_start_at=null,is_active=false
where id='bc000000-0000-0000-0001-000000000001';
set local role authenticated;
select throws_ok($$update public.submissions set producer_name='Inactive'
 where id='bc000000-0000-0000-0002-000000000001'$$,'P0001','submission period is closed','inactive event still rejected');
reset role;
select * from finish();
rollback;
