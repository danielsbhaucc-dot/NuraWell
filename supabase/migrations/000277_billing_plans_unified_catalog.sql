-- 000277: align billing_plans (dark @saas/billing platform) with the unified plan catalog
-- (apps/web/lib/billing/catalog.ts, the single source of truth; tests/billing-catalog.test.ts compares the two).
--
-- Same codes and prices as before (basic / whatsapp / phone, ILS incl. VAT, in agorot). Changes:
--  - names match the pricing page (phone = "פרימיום עם שיחות");
--  - features carry every catalog entitlement (daily_chat_messages, monthly_ai_budget_usd, journey_stations, ...);
--  - whatsapp is no longer sold (active = false): there is no WhatsApp channel yet. The row stays for the data model.
-- Idempotent upsert; no subscriptions are touched.
insert into public.billing_plans (product_id, code, name_he, price_agorot, billing_interval, prices_include_vat, badge_he, features, active, sort) values
  ('nurawell', 'basic', 'בסיסי', 17900, 'monthly', true, 'הכי משתלם', '{"almog_chat":true,"journey":true,"whatsapp":false,"phone_minutes":0,"daily_chat_messages":true,"monthly_ai_budget_usd":10,"journey_stations":true,"guides":true,"proactive_almog":true,"followup_tracks":true,"priority_models":false,"sos":true}'::jsonb, true, 1),
  ('nurawell', 'whatsapp', 'בסיסי + WhatsApp', 19900, 'monthly', true, null, '{"almog_chat":true,"journey":true,"whatsapp":true,"phone_minutes":0,"daily_chat_messages":true,"monthly_ai_budget_usd":12,"journey_stations":true,"guides":true,"proactive_almog":true,"followup_tracks":true,"priority_models":false,"sos":true}'::jsonb, false, 2),
  ('nurawell', 'phone', 'פרימיום עם שיחות', 44900, 'monthly', true, null, '{"almog_chat":true,"journey":true,"whatsapp":true,"phone_minutes":30,"daily_chat_messages":true,"monthly_ai_budget_usd":25,"journey_stations":true,"guides":true,"proactive_almog":true,"followup_tracks":true,"priority_models":true,"sos":true}'::jsonb, true, 3)
on conflict (product_id, code) do update set
  name_he = excluded.name_he,
  price_agorot = excluded.price_agorot,
  billing_interval = excluded.billing_interval,
  prices_include_vat = excluded.prices_include_vat,
  badge_he = excluded.badge_he,
  features = excluded.features,
  active = excluded.active,
  sort = excluded.sort,
  updated_at = now();
