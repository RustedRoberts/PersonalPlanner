-- Voice Idea Capture & Structuring System
-- Initial schema: ideas + bucket_summaries
-- RLS deliberately skipped for now (single-user app). Revisit if this ever
-- becomes multi-user or is exposed beyond the password-protected dashboard.

-- 0. Required for gen_random_uuid() below. Supabase usually enables this by
-- default, but explicit is safer than assumed on a fresh project.
create extension if not exists pgcrypto;

-- 1. Fixed bucket list, enforced at the DB level
create type bucket_type as enum (
  'threat-hunting',
  'detection-engineering',
  'blog-posts',
  'business-development',
  'catch-all'
);

-- 2. Idea lifecycle status
create type idea_status as enum (
  'raw',
  'structured',
  'completed'
);

-- 3. Ideas table
create table ideas (
  id uuid primary key default gen_random_uuid(),
  telegram_message_id text not null,
  raw_transcript text not null,
  bucket bucket_type,                  -- nullable: not known until classification step runs
  structured_output text,              -- nullable: not known until structuring step runs
  status idea_status not null default 'raw',
  created_at timestamptz not null default now(),
  structured_at timestamptz
);

-- Helpful index for the batch job's main query: "give me everything still raw"
create index idx_ideas_status on ideas (status);

-- Helpful index for dashboard filtering by bucket
create index idx_ideas_bucket on ideas (bucket);

-- 4. Bucket summaries table
-- One row per bucket EXCLUDING catch-all (catch-all has no summary/rules by design)
create table bucket_summaries (
  bucket bucket_type primary key,
  summary text not null default '',
  rules text not null default '',
  updated_at timestamptz not null default now()
);

-- Seed the four real buckets (catch-all intentionally omitted)
insert into bucket_summaries (bucket, summary, rules) values
  ('threat-hunting', '', ''),
  ('detection-engineering', '', ''),
  ('blog-posts', '', ''),
  ('business-development', '', '');
