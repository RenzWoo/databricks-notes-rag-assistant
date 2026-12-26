import { useMemo } from 'react';
import { Link } from 'react-router';
import ReactMarkdown, { defaultUrlTransform, type Components, type UrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { NoteLink } from '../../../../shared/types';
import { parseNoteUrl, titleKey, wikiLinks } from '@/lib/wiki-markdown';

const REMARK_PLUGINS = [remarkGfm, wikiLinks];
const EXTERNAL_URL_PATTERN = /^https?:\/\//i;

const urlTransform: UrlTransform = (url) => {
  if (url.startsWith('note:')) return url;
  return defaultUrlTransform(url);
};

interface MarkdownPreviewProps {
  content: string;
  notes: NoteLink[];
  currentNoteId?: number;
}

export function MarkdownPreview({ content, notes, currentNoteId }: MarkdownPreviewProps) {
  const noteIdsByTitle = useMemo(() => {
    const map = new Map<string, number>();
    for (const note of notes) {
      if (note.id === currentNoteId) continue;
      const key = titleKey(note.title);
      if (!map.has(key)) map.set(key, note.id);
    }
    return map;
  }, [notes, currentNoteId]);

  const components = useMemo<Components>(
    () => ({
      a({ node: _node, href, children, ...props }) {
        if (href && href.startsWith('note:')) {
          const title = parseNoteUrl(href);
          const id = title === null ? undefined : noteIdsByTitle.get(titleKey(title));
          if (id === undefined) {
            return (
              <span className="wiki-link wiki-link--unresolved" title="No note with this title exists">
                {children}
              </span>
            );
          }
          return (
            <Link to={`/notes/${id}`} className="wiki-link">
              {children}
            </Link>
          );
        }

        if (href && EXTERNAL_URL_PATTERN.test(href)) {
          return (
            <a {...props} href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          );
        }

        return (
          <a {...props} href={href}>
            {children}
          </a>
        );
      },
    }),
    [noteIdsByTitle]
  );

  return (
    <div className="markdown-preview">
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} urlTransform={urlTransform} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  );
}
