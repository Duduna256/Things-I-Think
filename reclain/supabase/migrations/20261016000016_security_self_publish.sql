-- Two more guards from the review of the Money and Verification tools.
--   1. A security firm goes live only once its registration check has passed, whichever way it
--      gets there. Migration 15 covered the team's approval (admin_set_business_status); this
--      covers the owner's own "Send it in" when require_business_approval is off, which goes
--      straight to published through guard_business_update.
--   2. staff_busy() is only called from create_booking(); like post_entry() in migration 15 it
--      was created after migration 1's blanket revoke and had kept Postgres's default grant.

create or replace function public.guard_business_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  needs_approval boolean;
begin
  if pg_trigger_depth() > 1
     or public.is_admin()
     or coalesce((select auth.jwt() ->> 'role'), 'service_role') = 'service_role' then
    return new;
  end if;
  new.rating_avg := old.rating_avg;
  new.rating_count := old.rating_count;
  new.rating_sum := old.rating_sum;
  new.is_featured := old.is_featured;
  new.owner_id := old.owner_id;
  new.sort := old.sort;
  new.image_url := old.image_url; -- set by the team, not through the API
  new.is_new := old.is_new;
  new.tier := old.tier; -- granted by the team after its checks
  select (value)::boolean into needs_approval from public.app_settings where key = 'require_business_approval';
  needs_approval := coalesce(needs_approval, true);
  if new.status <> old.status then
    if new.status = 'suspended' or old.status = 'suspended' then
      raise exception 'This business is suspended. Email us to sort it out.' using errcode = '42501';
    end if;
    if new.status = 'published' and needs_approval then
      raise exception 'New businesses are published after a quick review.' using errcode = '42501';
    end if;
  end if;
  if needs_approval and old.status = 'published' and new.category_id = 'escort' and old.category_id is distinct from 'escort' then
    new.status := 'pending';
  end if;
  -- With approval off an owner publishes themselves, but a security firm still needs its
  -- registration check passed first (the same rule admin_set_business_status applies).
  if new.status = 'published' and old.status <> 'published' and new.category_id = 'escort'
     and not exists (select 1 from public.business_checks c where c.business_id = new.id and c.kind = 'registration' and c.status = 'passed') then
    raise exception 'Security firms go live once their registration check has passed.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.staff_busy(uuid, timestamptz, timestamptz) from public, anon, authenticated;
