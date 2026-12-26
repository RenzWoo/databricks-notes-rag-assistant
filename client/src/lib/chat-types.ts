export interface RagSource {
  index: number;
  noteId: number;
  title: string;
  content: string;
  similarity: number;
}

export interface Chat {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface PersistedChatMessage {
  id: string;
  chat_id: string;
  role: string;
  content: string;
  sources: RagSource[];
  created_at: string;
}

export interface ReindexResult {
  notes: number;
  chunks: number;
  failed: number;
}
