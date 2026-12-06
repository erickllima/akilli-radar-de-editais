create table if not exists public.beta_feedback (
 user_id uuid not null references auth.users(id) on delete cascade,
 survey_version text not null default 'beta-v1' check(survey_version='beta-v1'),
 usage_frequency text not null check(usage_frequency in ('once','few','weekly','daily')),
 onboarding smallint check(onboarding between 1 and 5),
 usability smallint check(usability between 1 and 5),
 relevance smallint check(relevance between 1 and 5),
 data_quality smallint check(data_quality between 1 and 5),
 catalog_volume smallint check(catalog_volume between 1 and 5),
 strategic_value smallint check(strategic_value between 1 and 5),
 trust smallint check(trust between 1 and 5),
 overall smallint not null check(overall between 1 and 5),
 nps smallint check(nps between 0 and 10),
 outcome text not null check(outcome in ('none','found','saved','started','submitted','not_tested')),
 time_saved text check(time_saved in ('none','under30','30to60','1to3','over3','unknown')),
 retention text not null check(retention in ('daily','weekly','monthly','unlikely','unknown')),
 purchase_intent text not null check(purchase_intent in ('yes','maybe','no','unknown')),
 preferred_plan text check(preferred_plan in ('essencial','estrategico','services','none','unknown')),
 monthly_budget text check(monthly_budget in ('zero','under50','50to99','100to249','250plus','unknown')),
 strengths text check(char_length(strengths)<=2000),
 friction text check(char_length(friction)<=2000),
 missing_opportunities text check(char_length(missing_opportunities)<=2000),
 score_example text check(char_length(score_example)<=2000),
 next_feature text check(char_length(next_feature)<=2000),
 bug_details text check(char_length(bug_details)<=3000),
 contact_allowed boolean not null default false,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 primary key(user_id,survey_version)
);
alter table public.beta_feedback enable row level security;
revoke all on public.beta_feedback from public,anon,authenticated;
grant select,insert,update on public.beta_feedback to authenticated;
grant all on public.beta_feedback to service_role;
create policy beta_feedback_own_read on public.beta_feedback for select to authenticated using(user_id=(select auth.uid()));
create policy beta_feedback_own_insert on public.beta_feedback for insert to authenticated with check(user_id=(select auth.uid()));
create policy beta_feedback_own_update on public.beta_feedback for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create or replace function private.beta_feedback_timestamp() returns trigger language plpgsql security invoker set search_path='' as $$ begin new.created_at=old.created_at;new.updated_at=now();return new;end $$;
revoke all on function private.beta_feedback_timestamp() from public,anon,authenticated;
create trigger beta_feedback_timestamp before update on public.beta_feedback for each row execute function private.beta_feedback_timestamp();
