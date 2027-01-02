-- 000281: names the user mentioned in a naming context ("my friend is called X") that the name lexicon
-- does not know. Only keyed HMAC-SHA256 digests are stored (16 hex chars each), never the names, so the
-- column reveals nothing; the outbound PII guard hashes each word of a prompt and masks the matches.
alter table public.profiles add column if not exists pii_name_keys text[] not null default '{}';
