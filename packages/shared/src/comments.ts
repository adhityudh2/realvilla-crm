/** Records that carry a team conversation (comments with @mentions). */
export const COMMENT_OBJECTS = ['buyer', 'owner', 'property', 'deal'] as const;
export type CommentObject = (typeof COMMENT_OBJECTS)[number];

export const COMMENT_MAX_LENGTH = 5000;
export const COMMENT_MAX_MENTIONS = 20;

export interface CommentItem {
  id: string;
  objectKey: CommentObject;
  recordId: string;
  authorId: string | null;
  body: string;
  mentions: string[];
  createdAt: string;
  editedAt: string | null;
}
