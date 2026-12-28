-- Run in the existing Ottoclick Supabase project with privileged read access.
-- Save the result securely outside the repository. It contains password hashes.
select jsonb_build_object(
  'users', (select coalesce(jsonb_agg(jsonb_build_object(
    'uid', u.id,
    'email', u.email,
    'emailVerified', u.email_confirmed_at is not null,
    'disabled', u.banned_until > now(),
    'passwordHash', nullif(u.encrypted_password, ''),
    'admin', exists(select from public.site_admins a where a.user_id = u.id),
    'providers', (select coalesce(jsonb_agg(jsonb_build_object(
      'providerId', i.provider || '.com',
      'uid', i.provider_id
    )), '[]'::jsonb) from auth.identities i where i.user_id = u.id and i.provider <> 'email')
  )), '[]'::jsonb) from auth.users u),
  'content', (select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) from public.site_content c),
  'offers', (select coalesce(jsonb_agg(to_jsonb(o)), '[]'::jsonb) from public.store_offers o),
  'orders', (select coalesce(jsonb_agg(to_jsonb(o)), '[]'::jsonb) from public.store_orders o),
  'buckets', (select coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb) from storage.buckets b),
  'media', (select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb) from storage.objects m)
) as export_json;
