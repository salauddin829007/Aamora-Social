-- Add the initial AAMORA AI Ultra tier. These are request quotas, not prices.
insert into public.aamora_ai_plans (plan_key, daily_request_limit)
values ('ultra', 500)
on conflict (plan_key) do nothing;
