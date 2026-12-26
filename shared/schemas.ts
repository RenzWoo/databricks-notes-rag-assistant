import { z } from 'zod';

export const PrioritySchema = z.enum(['low', 'medium', 'high']);

const TitleSchema = z
  .string()
  .trim()
  .min(1, 'title is required')
  .max(200, 'title must be 200 characters or fewer');

const ContentSchema = z.string().max(100_000, 'content must be 100000 characters or fewer');

const TagNameSchema = z
  .string()
  .trim()
  .min(1, 'name is required')
  .max(50, 'name must be 50 characters or fewer');

export const CreateNoteBody = z.object({
  title: TitleSchema,
  content: ContentSchema.optional(),
  priority: PrioritySchema.optional(),
});

export const UpdateNoteBody = z
  .object({
    title: TitleSchema.optional(),
    content: ContentSchema.optional(),
    priority: PrioritySchema.optional(),
  })
  .refine((body) => body.title !== undefined || body.content !== undefined || body.priority !== undefined, {
    message: 'At least one of title, content, or priority is required',
  });

export const CreateTagBody = z.object({ name: TagNameSchema });

export const AttachTagBody = z.object({ name: TagNameSchema });
