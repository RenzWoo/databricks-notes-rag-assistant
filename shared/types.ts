export type Priority = 'low' | 'medium' | 'high';

export interface Tag {
  id: number;
  name: string;
}

export interface TagWithCount extends Tag {
  note_count: number;
}

export interface NoteLink {
  id: number;
  title: string;
}

export interface TimeEntry {
  id: number;
  note_id: number;
  started_at: string;
  ended_at: string | null;
}

export interface NoteSummary {
  id: number;
  title: string;
  priority: Priority;
  created_at: string;
  updated_at: string;
  tags: Tag[];
  total_seconds: number;
}

export interface NoteDetail extends NoteSummary {
  content: string;
  outgoing_links: NoteLink[];
  backlinks: NoteLink[];
  active_entry: TimeEntry | null;
}

export interface CreateNotePayload {
  title: string;
  content?: string;
  priority?: Priority;
}

export interface UpdateNotePayload {
  title?: string;
  content?: string;
  priority?: Priority;
}

export interface TagPayload {
  name: string;
}

export interface TimerResponse {
  entry: TimeEntry;
  total_seconds: number;
}
