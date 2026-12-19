import { useDirectory } from '../pages/properties/shared';
import { useI18n } from '../i18n';
import { Avatar } from '../ui';

export type TeamRole = [string | null | undefined, string];

/** A single identity can hold multiple roles without becoming multiple attendees. */
export function TeamMembers({ roles, fallbackNames }: { roles: TeamRole[]; fallbackNames?: Record<string, string> }) {
  const { tx } = useI18n();
  const { data } = useDirectory();
  const grouped = new Map<string, Set<string>>();
  for (const [id, role] of roles) {
    if (!id) continue;
    if (!grouped.has(id)) grouped.set(id, new Set());
    grouped.get(id)!.add(role);
  }
  return (
    <div className="flex flex-wrap gap-3">
      {[...grouped].map(([id, labels]) => {
        const u = data?.find((user) => user.id === id);
        const name = u ? [u.firstName, u.lastName].filter(Boolean).join(' ') : fallbackNames?.[id] ?? tx('Team member', 'Miembro del equipo');
        return (
          <div key={id} className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true"><Avatar name={name} color={u?.avatarColor} src={u?.avatarUrl} size={28} /></span>
            <div className="min-w-0">
              <div className="text-sm font-medium">{name}</div>
              <div className="text-xs text-muted-foreground">{[...labels].join(' · ')}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
