/**
 * Who may delete a project: its creator or a host. Editing and archiving stay
 * open to every member; delete is permanent and cascades to the project's
 * threads, files and notifications, so it is limited.
 *
 * Pure (no database, no server imports), so the DELETE route and the client
 * components that show or hide the delete control share one rule.
 */
export function canDeleteProject(
  user: { _id: unknown; role?: string } | null | undefined,
  createdBy: unknown,
): boolean {
  if (!user) return false;
  if (user.role === 'host') return true;
  return createdBy != null && String(createdBy) === String(user._id);
}
