-- Guards from the review of the Money and Verification tools.
--   1. post_entry() is for triggers and functions only. Postgres grants EXECUTE on a new function
--      to everyone unless told otherwise, and migration 1's blanket revoke only covered the
--      functions that existed then; the later helpers that need a signed-in user lose their
--      anonymous grant here too (staff_busy() follows in migration 16).
--   2. A late payment that lands on a booking that had already expired and lost its slot is
--      received and refunded at once, so nothing is counted as held for the business.
--   3. A payout can never exceed what reClain holds, checked under a row lock so two admins
--      recording at once can't pay the same money out twice.
--   4. A security firm's page is approved only once its registration check has passed, as the
--      owner's and the team's screens promise.

-- ---------- 1. Who may call what ----------
revoke execute on function public.post_entry(uuid, uuid, text, text, date, text, jsonb) from public, anon, authenticated;
revoke execute on function public.record_spend(uuid, text, int, text, text, date) from public, anon;
revoke execute on function public.admin_record_payout(uuid, int, date, date, text) from public, anon;
revoke execute on function public.ensure_ledger(uuid) from public, anon;
revoke execute on function public.admin_review_check(uuid, text, text) from public, anon;
revoke execute on function public.admin_set_business_tier(uuid, text) from public, anon;

-- ---------- 2. Bookings post their own entries as they move along ----------
create or replace function public.post_booking_entries()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pct int := coalesce((select (value)::int from public.app_settings where key = 'platform_fee_percent'), 10);
  v_fee int := round(new.total * v_pct / 100.0);
  v_on date := (now() at time zone 'Africa/Kampala')::date;
  v_online boolean := new.payment_method <> 'cash';
  v_memo text := 'Booking ' || new.ref;
begin
  if new.total = 0 then
    return null;
  end if;
  -- Earned: the customer owes the price once the job is done.
  if new.status = 'completed' and old.status <> 'completed' then
    perform public.post_entry(new.business_id, new.id, 'income', v_memo, v_on, new.ref,
      jsonb_build_array(jsonb_build_object('code', '1100', 'debit', new.total), jsonb_build_object('code', '4000', 'credit', new.total)));
  end if;
  -- Paid: cash goes in the till; online money is held by reClain until the payout.
  if new.payment_status = 'paid' and old.payment_status <> 'paid' then
    perform public.post_entry(new.business_id, new.id, 'receipt', v_memo, v_on, new.ref,
      jsonb_build_array(jsonb_build_object('code', case when v_online then '1200' else '1000' end, 'debit', new.total), jsonb_build_object('code', '1100', 'credit', new.total)));
  end if;
  -- reClain's fee comes out of online money it holds, once the job is done and paid.
  if v_online and v_fee > 0 and new.status = 'completed' and new.payment_status = 'paid' then
    perform public.post_entry(new.business_id, new.id, 'fee', v_memo || ' fee', v_on, new.ref,
      jsonb_build_array(jsonb_build_object('code', '5000', 'debit', v_fee), jsonb_build_object('code', '1200', 'credit', v_fee)));
  end if;
  -- Paid, then cancelled: the money goes back, so the receipt is reversed. The same when a late
  -- payment lands on a booking that had already expired and lost its slot (record_payment_result
  -- keeps it cancelled and marks it paid): the receipt and the refund post together.
  if new.status = 'cancelled' and new.payment_status = 'paid' and (old.status <> 'cancelled' or old.payment_status <> 'paid') then
    perform public.post_entry(new.business_id, new.id, 'refund', 'Refund for booking ' || new.ref, v_on, new.ref,
      jsonb_build_array(jsonb_build_object('code', '1100', 'debit', new.total), jsonb_build_object('code', case when v_online then '1200' else '1000' end, 'credit', new.total)));
  end if;
  return null;
end;
$$;

-- ---------- 3. A payout never exceeds what reClain holds ----------
create or replace function public.admin_record_payout(p_business uuid, p_amount int, p_from date, p_to date, p_reference text)
returns public.payouts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payout public.payouts;
  v_biz uuid;
  v_held int;
begin
  if not public.is_admin() then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter the amount sent, in shillings.' using errcode = '22023';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Pick the period this payout covers, with the end on or after the start.' using errcode = '22023';
  end if;
  -- One payout at a time per business: the row lock holds until this transaction ends, so a
  -- second admin recording at the same moment waits and then sees this payout in the balance.
  select id into v_biz from public.businesses where id = p_business for update;
  if v_biz is null then
    raise exception 'We couldn''t find that business.' using errcode = '22023';
  end if;
  perform public.ensure_ledger(p_business);
  select coalesce(sum(l.debit - l.credit), 0) into v_held
    from public.ledger_lines l
    join public.ledger_accounts a on a.id = l.account_id
   where a.business_id = p_business and a.code = '1200';
  if p_amount > v_held then
    raise exception 'reClain holds only UGX % for this business.', to_char(v_held, 'FM999,999,999,999') using errcode = '22023';
  end if;
  insert into public.payouts (business_id, amount, period_from, period_to, reference, created_by)
  values (p_business, p_amount, p_from, p_to, left(coalesce(p_reference, ''), 80), (select auth.uid()))
  returning * into v_payout;
  perform public.post_entry(p_business, null, 'payout', 'Payout from reClain for ' || to_char(p_from, 'DD Mon') || ' to ' || to_char(p_to, 'DD Mon'),
    (now() at time zone 'Africa/Kampala')::date, v_payout.id::text,
    jsonb_build_array(jsonb_build_object('code', '1010', 'debit', p_amount), jsonb_build_object('code', '1200', 'credit', p_amount)));
  return v_payout;
end;
$$;

-- ---------- 4. Security firms go live only once registered ----------
create or replace function public.admin_set_business_status(p_business uuid, p_status public.business_status)
returns public.businesses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_biz public.businesses;
begin
  if not public.is_admin() then
    raise exception 'Admins only.' using errcode = '42501';
  end if;
  if p_status = 'published'
     and exists (select 1 from public.businesses b where b.id = p_business and b.category_id = 'escort')
     and not exists (select 1 from public.business_checks c where c.business_id = p_business and c.kind = 'registration' and c.status = 'passed') then
    raise exception 'Pass their registration check first.' using errcode = '22023';
  end if;
  update public.businesses set status = p_status where id = p_business returning * into v_biz;
  return v_biz;
end;
$$;
