create schema if not exists extensions;
create extension if not exists vector with schema extensions;

create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now()
);

create table public.elections (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  election_date date
);

create table public.jurisdictions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  kind text not null check (kind in ('country', 'province', 'canton', 'parish')),
  parent_id uuid references public.jurisdictions (id),
  check (parent_id <> id)
);
create index jurisdictions_parent_id_idx on public.jurisdictions (parent_id);

create table public.candidates (
  id uuid primary key default gen_random_uuid(),
  election_id uuid not null references public.elections (id),
  jurisdiction_id uuid not null references public.jurisdictions (id),
  name text not null,
  office text not null,
  political_organization text,
  unique (id, election_id, jurisdiction_id, office)
);
create index candidates_election_jurisdiction_idx on public.candidates (election_id, jurisdiction_id);
create index candidates_jurisdiction_id_idx on public.candidates (jurisdiction_id);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null,
  election_id uuid not null references public.elections (id),
  jurisdiction_id uuid not null references public.jurisdictions (id),
  office text not null,
  title text not null,
  cne_source_url text not null,
  storage_path text not null unique,
  source_page integer not null default 1 check (source_page > 0),
  consulted_on date not null,
  processing_status text not null default 'pending'
    check (processing_status in ('pending', 'processing', 'ready', 'failed')),
  created_at timestamptz not null default now(),
  foreign key (candidate_id, election_id, jurisdiction_id, office)
    references public.candidates (id, election_id, jurisdiction_id, office)
);
create index documents_candidate_id_idx on public.documents (candidate_id);
create index documents_catalog_idx on public.documents (election_id, jurisdiction_id, processing_status);
create index documents_jurisdiction_id_idx on public.documents (jurisdiction_id);

create table public.document_pages (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  page_number integer not null check (page_number > 0),
  extracted_text text,
  unique (document_id, page_number)
);

create table public.document_chunks (
  id uuid primary key default gen_random_uuid(),
  document_page_id uuid not null references public.document_pages (id) on delete cascade,
  chunk_index integer not null check (chunk_index >= 0),
  content text not null,
  embedding extensions.vector(1024),
  unique (document_page_id, chunk_index),
  unique (id, document_page_id)
);
comment on column public.document_chunks.embedding is 'Vector BGE-M3 de 1024 dimensiones.';
create index document_chunks_embedding_hnsw_idx on public.document_chunks using hnsw (embedding extensions.vector_cosine_ops);

create table public.ingestion_jobs (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed')),
  error_message text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  check (finished_at >= started_at)
);
create index ingestion_jobs_document_id_idx on public.ingestion_jobs (document_id);
create index ingestion_jobs_status_created_at_idx on public.ingestion_jobs (status, created_at);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index conversations_user_created_at_idx on public.conversations (user_id, created_at);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz not null default now()
);
create index messages_conversation_created_at_idx on public.messages (conversation_id, created_at);

create table public.citations (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages (id) on delete cascade,
  document_page_id uuid not null references public.document_pages (id),
  document_chunk_id uuid,
  excerpt text,
  unique (id, message_id),
  foreign key (document_chunk_id, document_page_id) references public.document_chunks (id, document_page_id)
);
create index citations_message_id_idx on public.citations (message_id);
create index citations_document_page_id_idx on public.citations (document_page_id);
create index citations_document_chunk_id_idx on public.citations (document_chunk_id);

create table public.model_versions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  version text not null,
  kind text not null check (kind in ('embedding', 'generator', 'verifier')),
  artifact_path text,
  created_at timestamptz not null default now(),
  unique (kind, name, version)
);

create table public.verification_results (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages (id) on delete cascade,
  model_version_id uuid not null references public.model_versions (id),
  evidence_citation_id uuid,
  claim text not null,
  verdict text not null check (verdict in ('supported', 'contradicted', 'insufficient_evidence')),
  confidence double precision check (confidence between 0 and 1),
  created_at timestamptz not null default now(),
  foreign key (evidence_citation_id, message_id) references public.citations (id, message_id)
    on delete set null (evidence_citation_id)
);
create index verification_results_message_id_idx on public.verification_results (message_id);
create index verification_results_model_version_id_idx on public.verification_results (model_version_id);
create index verification_results_evidence_citation_id_idx on public.verification_results (evidence_citation_id);

create table public.training_samples (
  id uuid primary key default gen_random_uuid(),
  document_chunk_id uuid references public.document_chunks (id),
  claim text not null,
  evidence_text text,
  label text not null check (label in ('supported', 'contradicted', 'insufficient_evidence')),
  split text check (split in ('train', 'validation', 'test')),
  created_at timestamptz not null default now()
);
create index training_samples_document_chunk_id_idx on public.training_samples (document_chunk_id);
create index training_samples_split_idx on public.training_samples (split);

create table public.experiments (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  dataset_version text not null,
  verifier_model_version_id uuid references public.model_versions (id),
  configuration jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index experiments_verifier_model_version_id_idx on public.experiments (verifier_model_version_id);

create table public.experiment_results (
  id uuid primary key default gen_random_uuid(),
  experiment_id uuid not null references public.experiments (id) on delete cascade,
  mode text not null check (mode in ('rag', 'rag_with_verification')),
  metric text not null,
  value double precision not null,
  created_at timestamptz not null default now(),
  unique (experiment_id, mode, metric)
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users (id) on delete set null,
  action text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_user_id_idx on public.audit_logs (user_id);
create index audit_logs_created_at_idx on public.audit_logs (created_at);

alter table public.users enable row level security;
alter table public.elections enable row level security;
alter table public.jurisdictions enable row level security;
alter table public.candidates enable row level security;
alter table public.documents enable row level security;
alter table public.document_pages enable row level security;
alter table public.document_chunks enable row level security;
alter table public.ingestion_jobs enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.citations enable row level security;
alter table public.verification_results enable row level security;
alter table public.training_samples enable row level security;
alter table public.model_versions enable row level security;
alter table public.experiments enable row level security;
alter table public.experiment_results enable row level security;
alter table public.audit_logs enable row level security;

revoke all on table
  public.users, public.elections, public.jurisdictions, public.candidates, public.documents,
  public.document_pages, public.document_chunks, public.ingestion_jobs, public.conversations,
  public.messages, public.citations, public.verification_results, public.training_samples,
  public.model_versions, public.experiments, public.experiment_results, public.audit_logs
from public, anon, authenticated;

grant select on table public.elections, public.jurisdictions, public.candidates, public.documents to anon, authenticated;
grant select on table public.users, public.conversations, public.messages, public.citations,
  public.verification_results to authenticated;
grant select, insert, update, delete on table
  public.users, public.elections, public.jurisdictions, public.candidates, public.documents,
  public.document_pages, public.document_chunks, public.ingestion_jobs, public.conversations,
  public.messages, public.citations, public.verification_results, public.training_samples,
  public.model_versions, public.experiments, public.experiment_results, public.audit_logs
to service_role;

create policy elections_read on public.elections for select to anon, authenticated using (true);
create policy jurisdictions_read on public.jurisdictions for select to anon, authenticated using (true);
create policy candidates_read on public.candidates for select to anon, authenticated using (true);
create policy ready_documents_read on public.documents for select to anon, authenticated
  using (processing_status = 'ready');

create policy users_read_own on public.users for select to authenticated
  using (id = (select auth.uid()));
create policy conversations_read_own on public.conversations for select to authenticated
  using (user_id = (select auth.uid()));

-- Las subconsultas respetan las políticas de la tabla padre.
create policy messages_read_own on public.messages for select to authenticated
  using (exists (select 1 from public.conversations where id = messages.conversation_id));
create policy citations_read_own on public.citations for select to authenticated
  using (exists (select 1 from public.messages where id = citations.message_id));
create policy verification_results_read_own on public.verification_results for select to authenticated
  using (exists (select 1 from public.messages where id = verification_results.message_id));
