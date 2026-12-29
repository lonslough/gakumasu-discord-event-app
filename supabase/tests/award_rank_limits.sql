begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
create function pg_temp.award_options(ids text[]) returns jsonb language sql as $$
 select jsonb_agg(jsonb_build_object('id',id,'name',id,'shortName',id,'enabled',true)) from unnest(ids) id;
$$;
insert into auth.users(id,email)
 select ('a3200000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,'award-'||i||'@app.invalid' from generate_series(1,104)i;
insert into public.profiles(id,user_id,role)
 select ('a3200000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,'award-'||i,case when i=104 then 'admin' else 'user' end from generate_series(1,104)i;
update public.event_editions set is_active=false where is_active;
insert into public.event_editions(id,name,character_options,is_active,ranking_published)
 values ('a3200000-0000-0000-0001-000000000001','Award fixture',pg_temp.award_options(array['sena','tsubame']),true,false),
 ('a3200000-0000-0000-0001-000000000002','Other fixture',pg_temp.award_options(array['sena','tsubame']),false,true);
select is((select award_rank_limit from public.event_editions where id='a3200000-0000-0000-0001-000000000001'),3,'new edition defaults to three');
select throws_ok($t$update public.event_editions set award_rank_limit=0 where id='a3200000-0000-0000-0001-000000000001'$t$,'23514',null,'zero rejected');
select throws_ok($t$update public.event_editions set award_rank_limit=-1 where id='a3200000-0000-0000-0001-000000000001'$t$,'23514',null,'negative rejected');
select throws_ok($t$update public.event_editions set award_rank_limit=101 where id='a3200000-0000-0000-0001-000000000001'$t$,'23514',null,'above 100 rejected');
insert into public.submissions(id,event_id,user_id,discord_username,producer_name,category,entry_division,updated_at)
 select ('a3200000-0000-0000-0002-'||lpad(i::text,12,'0'))::uuid,
 'a3200000-0000-0000-0001-000000000001',('a3200000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,
 'PRIVATE NAME '||i,'PRIVATE P','sena','open','2026-01-01'::timestamptz+i*interval '1 second' from generate_series(1,102)i;
insert into public.submission_reviews(submission_id,verification_status,confirmed_score,admin_note)
 select ('a3200000-0000-0000-0002-'||lpad(i::text,12,'0'))::uuid,
 case when i=101 then 'pending' when i=102 then 'invalid' else 'verified' end,
 case when i=100 then 0 when i in (1,2) then 100000 else 100000-i*100 end,'PRIVATE NOTE' from generate_series(1,102)i;
set local role authenticated;
select set_config('request.jwt.claim.sub','a3200000-0000-0000-0000-000000000101',true);
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001'),'{"status":"score","score":99700}'::jsonb,'pending caller gets verified Nth score even unpublished');
select is((select count(*)::integer from jsonb_object_keys(public.get_my_award_line('a3200000-0000-0000-0001-000000000001'))),2,'only status and score returned');
select ok(public.get_my_award_line('a3200000-0000-0000-0001-000000000001')::text not like '%PRIVATE%','no names or notes leaked');
select throws_ok($t$select public.get_public_rankings('a3200000-0000-0000-0001-000000000001')$t$,'42501','ranking is not published','full ranking remains unpublished');
select set_config('request.jwt.claim.sub','a3200000-0000-0000-0000-000000000102',true);
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001')->>'score','99700','invalid caller still gets cutoff');
select set_config('request.jwt.claim.sub','a3200000-0000-0000-0000-000000000103',true);
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001')->>'status','hidden','unanswered caller hidden');
select is(public.get_my_award_line(null)->>'status','closed','null event closed');
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000099')->>'status','closed','missing event closed');
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000002')->>'status','closed','inactive event closed');
select set_config('request.jwt.claim.sub','a3200000-0000-0000-0000-000000000001',true);
update public.event_editions set award_rank_limit=1 where id='a3200000-0000-0000-0001-000000000001';
select is((select award_rank_limit from public.event_editions where id='a3200000-0000-0000-0001-000000000001'),3,'ordinary user update has no effect under RLS');
reset role;
update public.event_editions set award_rank_limit=100 where id='a3200000-0000-0000-0001-000000000001';
set local role authenticated;
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001'),'{"status":"score","score":0}'::jsonb,'100th score is zero, not shortage');
select is(public.get_event_settings()->>'award_rank_limit','100','entry settings return limit');
select is(public.list_my_submission_history()->0->>'award_rank_limit','100','history returns current limit');
reset role;
update public.submission_reviews set verification_status='pending' where submission_id='a3200000-0000-0000-0002-000000000100';
set local role authenticated;
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001'),'{"status":"score","score":90100}'::jsonb,'fewer than N verified participants returns last verified score');
reset role;
update public.event_editions set award_rank_limit=null where id='a3200000-0000-0000-0001-000000000001';
set local role authenticated;
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001')->>'status','hidden','unset hidden');
select is(public.list_my_submission_history()->0->'award_rank_limit','null'::jsonb,'history preserves unset');
reset role;
update public.event_editions set award_rank_limit=2 where id='a3200000-0000-0000-0001-000000000001';
set local role authenticated;
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001')->>'score','100000','tied users occupy separate places');
select is(public.list_my_submission_history()->0->>'rank','1','earlier updated timestamp wins tie');
reset role;
-- A different category and division must not contaminate the caller's cutoff.
update public.submissions set category='tsubame' where id='a3200000-0000-0000-0002-000000000002';
update public.submission_reviews set verification_status='verified',confirmed_score=200000 where submission_id='a3200000-0000-0000-0002-000000000002';
insert into public.submissions(id,event_id,user_id,discord_username,producer_name,category,entry_division)
 values ('a3200000-0000-0000-0002-000000000103','a3200000-0000-0000-0001-000000000001','a3200000-0000-0000-0000-000000000103','Other division','P','sena','switch_off');
insert into public.submission_reviews(submission_id,verification_status,confirmed_score)
 values ('a3200000-0000-0000-0002-000000000103','verified',300000);
set local role authenticated;
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001')->>'score','99700','pair groups exclude other category and division');
reset role;
update public.event_editions set character_selection_mode='free' where id='a3200000-0000-0000-0001-000000000001';
set local role authenticated;
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001')->>'score','100000','free combines both actual characters');
reset role;
update public.event_editions set character_options=pg_temp.award_options(array['saki','temari','kotone','mao','lilja','china','sumika','hiro','rinami','ume','misuzu','sena','tsubame']) where id='a3200000-0000-0000-0001-000000000001';
update public.submissions set producer_name='Resubmitted unspecified' where id='a3200000-0000-0000-0002-000000000001';
set local role authenticated;
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001')->>'score','99700','unspecified pending caller gets combined cutoff');
reset role;
update public.event_editions set character_selection_mode='pair',character_options=pg_temp.award_options(array['sena','tsubame']) where id='a3200000-0000-0000-0001-000000000001';
set local role authenticated;
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001')->>'status','hidden','pair with unspecified saved answer has no class');
reset role;
update public.event_editions set character_selection_mode='free' where id='a3200000-0000-0000-0001-000000000001';
update public.event_editions set submission_start_at=now(),submission_end_at=now()+interval '1 hour' where id='a3200000-0000-0000-0001-000000000001';
set local role authenticated;
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001')->>'status','score','exact start accepted');
reset role;
update public.event_editions set submission_start_at=now()-interval '1 hour',submission_end_at=now() where id='a3200000-0000-0000-0001-000000000001';
set local role authenticated;
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001')->>'status','score','exact end accepted');
reset role;
update public.event_editions set submission_end_at=now()-interval '1 second' where id='a3200000-0000-0000-0001-000000000001';
set local role authenticated;
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001')->>'status','closed','after end closed');
select set_config('request.jwt.claim.sub','',true);
select throws_ok($t$select public.get_my_award_line('a3200000-0000-0000-0001-000000000001')$t$,'42501','authentication required','missing uid rejected');
reset role;
select ok(not has_function_privilege('anon','public.get_my_award_line(uuid)','execute'),'anonymous RPC execution denied');
select ok(has_function_privilege('authenticated','public.get_my_award_line(uuid)','execute'),'authenticated RPC execution allowed');
-- The caller's own award position never replaces the cutoff score.
reset role;
update public.event_editions set character_selection_mode='pair',character_options=pg_temp.award_options(array['sena','tsubame']),award_rank_limit=3,submission_start_at=null,submission_end_at=null
 where id='a3200000-0000-0000-0001-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','a3200000-0000-0000-0000-000000000099',true);
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001')->>'score','99500','caller below award positions still sees Nth score');
select set_config('request.jwt.claim.sub','a3200000-0000-0000-0000-000000000003',true);
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001')->>'score','99500','caller within award positions sees same cutoff');
reset role;
update public.event_editions set award_rank_limit=100 where id='a3200000-0000-0000-0001-000000000001';
update public.submission_reviews set verification_status='pending'
 where submission_id in (select id from public.submissions where event_id='a3200000-0000-0000-0001-000000000001');
update public.submission_reviews set verification_status='verified',confirmed_score=0
 where submission_id='a3200000-0000-0000-0002-000000000099';
set local role authenticated;
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001'),' {"status":"score","score":0}'::jsonb,'one verified zero score with N=100 stays zero');
reset role;
update public.submission_reviews set verification_status='pending'
 where submission_id='a3200000-0000-0000-0002-000000000099';
set local role authenticated;
select is(public.get_my_award_line('a3200000-0000-0000-0001-000000000001'),'{"status":"empty","score":null}'::jsonb,'no verified scores returns empty even if pending scores exist');
reset role;
select * from finish();
rollback;
