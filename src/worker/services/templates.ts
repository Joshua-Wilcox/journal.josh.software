import type { NoteTemplate } from '@shared/types';
import { newId } from '../crypto';

interface TemplateRow {
  id: string;
  user_id: string;
  name: string;
  icon: string;
  body_markdown: string;
  is_builtin: number;
  sort_order: number;
  created_at: string;
}

function mapTemplate(r: TemplateRow): NoteTemplate {
  return {
    id: r.id,
    userId: r.user_id,
    name: r.name,
    icon: r.icon,
    bodyMarkdown: r.body_markdown,
    isBuiltin: Boolean(r.is_builtin),
    sortOrder: r.sort_order,
    createdAt: r.created_at,
  };
}

export async function listTemplates(db: D1Database, userId: string): Promise<NoteTemplate[]> {
  const { results } = await db
    .prepare('SELECT * FROM note_templates WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC')
    .bind(userId)
    .all<TemplateRow>();
  return results.map(mapTemplate);
}

export async function createTemplate(
  db: D1Database,
  userId: string,
  input: { name: string; icon?: string; bodyMarkdown: string }
): Promise<NoteTemplate> {
  const id = newId();
  const now = new Date().toISOString();
  const maxRow = await db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM note_templates WHERE user_id = ?')
    .bind(userId)
    .first<{ m: number }>();

  await db
    .prepare(
      `INSERT INTO note_templates (id, user_id, name, icon, body_markdown, is_builtin, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
    )
    .bind(id, userId, input.name.trim(), input.icon || 'file-text', input.bodyMarkdown, (maxRow?.m ?? -1) + 1, now)
    .run();

  const row = await db.prepare('SELECT * FROM note_templates WHERE id = ?').bind(id).first<TemplateRow>();
  return mapTemplate(row!);
}

export async function updateTemplate(
  db: D1Database,
  userId: string,
  templateId: string,
  patch: { name?: string; icon?: string; bodyMarkdown?: string; sortOrder?: number }
): Promise<NoteTemplate | null> {
  const current = await db
    .prepare('SELECT * FROM note_templates WHERE id = ? AND user_id = ?')
    .bind(templateId, userId)
    .first<TemplateRow>();
  if (!current) return null;

  await db
    .prepare(
      `UPDATE note_templates SET name = ?, icon = ?, body_markdown = ?, sort_order = ?
       WHERE id = ? AND user_id = ?`
    )
    .bind(
      patch.name !== undefined ? patch.name.trim() : current.name,
      patch.icon ?? current.icon,
      patch.bodyMarkdown ?? current.body_markdown,
      patch.sortOrder ?? current.sort_order,
      templateId,
      userId
    )
    .run();

  const updated = await db.prepare('SELECT * FROM note_templates WHERE id = ?').bind(templateId).first<TemplateRow>();
  return updated ? mapTemplate(updated) : null;
}

export async function deleteTemplate(db: D1Database, userId: string, templateId: string): Promise<boolean> {
  const res = await db
    .prepare('DELETE FROM note_templates WHERE id = ? AND user_id = ?')
    .bind(templateId, userId)
    .run();
  return (res.meta.changes ?? 0) > 0;
}
