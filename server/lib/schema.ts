import type { AppKitWithLakebase } from './db-types';

const SETUP_STEPS: Array<{ name: string; sql: string }> = [
  {
    name: 'create schema app',
    sql: 'CREATE SCHEMA IF NOT EXISTS app',
  },
  {
    name: 'create table app.notes',
    sql: `
      CREATE TABLE IF NOT EXISTS app.notes (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `,
  },
  {
    name: 'create unique index on app.notes (lower(title))',
    sql: 'CREATE UNIQUE INDEX IF NOT EXISTS notes_title_lower_idx ON app.notes (lower(title))',
  },
  {
    name: 'create table app.tags',
    sql: `
      CREATE TABLE IF NOT EXISTS app.tags (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `,
  },
  {
    name: 'create unique index on app.tags (lower(name))',
    sql: 'CREATE UNIQUE INDEX IF NOT EXISTS tags_name_lower_idx ON app.tags (lower(name))',
  },
  {
    name: 'create table app.note_tags',
    sql: `
      CREATE TABLE IF NOT EXISTS app.note_tags (
        note_id INTEGER NOT NULL REFERENCES app.notes(id) ON DELETE CASCADE,
        tag_id INTEGER NOT NULL REFERENCES app.tags(id) ON DELETE CASCADE,
        PRIMARY KEY (note_id, tag_id)
      )
    `,
  },
  {
    name: 'create index on app.note_tags (tag_id)',
    sql: 'CREATE INDEX IF NOT EXISTS note_tags_tag_id_idx ON app.note_tags (tag_id)',
  },
  {
    name: 'create table app.note_links',
    sql: `
      CREATE TABLE IF NOT EXISTS app.note_links (
        source_note_id INTEGER NOT NULL REFERENCES app.notes(id) ON DELETE CASCADE,
        target_note_id INTEGER NOT NULL REFERENCES app.notes(id) ON DELETE CASCADE,
        PRIMARY KEY (source_note_id, target_note_id),
        CHECK (source_note_id <> target_note_id)
      )
    `,
  },
  {
    name: 'create index on app.note_links (target_note_id)',
    sql: 'CREATE INDEX IF NOT EXISTS note_links_target_note_id_idx ON app.note_links (target_note_id)',
  },
  {
    name: 'create table app.time_entries',
    sql: `
      CREATE TABLE IF NOT EXISTS app.time_entries (
        id SERIAL PRIMARY KEY,
        note_id INTEGER NOT NULL REFERENCES app.notes(id) ON DELETE CASCADE,
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        ended_at TIMESTAMPTZ NULL
      )
    `,
  },
  {
    name: 'create partial unique index on app.time_entries (note_id) WHERE ended_at IS NULL',
    sql: `
      CREATE UNIQUE INDEX IF NOT EXISTS time_entries_one_active_per_note_idx
        ON app.time_entries (note_id) WHERE ended_at IS NULL
    `,
  },
  {
    name: 'create index on app.time_entries (note_id)',
    sql: 'CREATE INDEX IF NOT EXISTS time_entries_note_id_idx ON app.time_entries (note_id)',
  },
  {
    name: 'drop table app.todos',
    sql: 'DROP TABLE IF EXISTS app.todos',
  },
];

export async function setupNotesSchema(appkit: AppKitWithLakebase): Promise<void> {
  for (const step of SETUP_STEPS) {
    try {
      await appkit.lakebase.query(step.sql);
    } catch (err) {
      const cause = err as Error & { code?: string };
      const wrapped = new Error(`setup step "${step.name}" failed: ${cause.message}`) as Error & {
        code?: string;
      };
      wrapped.code = cause.code;
      throw wrapped;
    }
  }

  console.log(
    '[notes] Schema app ready (notes, tags, note_tags, note_links, time_entries; app.todos dropped)',
  );
}
