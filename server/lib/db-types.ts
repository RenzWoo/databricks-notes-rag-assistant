import type { Application } from 'express';
import type { PoolClient, QueryResult, QueryResultRow } from 'pg';
import type { Priority } from '../../shared/types';

export interface Queryable {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<T>>;
}

export interface AppKitWithLakebase {
  lakebase: {
    query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      values?: unknown[],
    ): Promise<QueryResult<T>>;
    pool: {
      connect(): Promise<PoolClient>;
    };
  };
  server: {
    extend(fn: (app: Application) => void): void;
  };
}

export type NoteRow = {
  id: number;
  title: string;
  content: string;
  priority: Priority;
  created_at: Date;
  updated_at: Date;
};

export type NoteSummaryRow = {
  id: number;
  title: string;
  priority: Priority;
  created_at: Date;
  updated_at: Date;
  tags: { id: number; name: string }[] | null;
  total_seconds: number | null;
};

export type TagRow = {
  id: number;
  name: string;
  created_at: Date;
};

export type TagWithCountRow = TagRow & {
  note_count: number;
};

export type TimeEntryRow = {
  id: number;
  note_id: number;
  started_at: Date;
  ended_at: Date | null;
};
