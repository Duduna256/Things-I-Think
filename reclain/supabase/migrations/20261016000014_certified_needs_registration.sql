-- Certified means a registered business with a checked trade certificate, for everyone, not only
-- security firms. The app already asks for registration at this tier; the database now says the same,
-- so the two never disagree about what a badge needs.
create or replace function public.admin_set_business_tier(p_business uuid, p_tier text)
returns public.businesses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_biz public.businesses;
  v_needed text[];
  v_missing text[];
begin
  if not public.is_admin() then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  select * into v_biz from public.businesses where id = p_business;
  if not found then
    raise exception 'Business not found.' using errcode = 'P0002';
  end if;
  v_needed := case p_tier
    when 'registered' then '{}'::text[]
    when 'verified' then array['identity', 'references', 'address']
    when 'guaranteed' then array['identity', 'references', 'address', 'competence'] || case when v_biz.category_id = 'escort' then array['registration'] else '{}'::text[] end
    when 'certified' then array['identity', 'references', 'address', 'competence', 'registration', 'certification']
  end;
  if v_needed is null then
    raise exception 'Unknown tier.' using errcode = '22023';
  end if;
  select coalesce(array_agg(k), '{}') into v_missing
    from unnest(v_needed) k
   where not exists (select 1 from public.business_checks c where c.business_id = p_business and c.kind = k and c.status = 'passed');
  if array_length(v_missing, 1) > 0 then
    raise exception 'Not yet: % still to pass.', array_to_string(v_missing, ', ') using errcode = '22023';
  end if;
  update public.businesses set tier = p_tier where id = p_business returning * into v_biz;
  return v_biz;
end;
$$;
