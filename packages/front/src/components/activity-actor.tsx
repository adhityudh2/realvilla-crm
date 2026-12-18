import { SettingsIcon, UserRoundIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useI18n } from '../i18n';
import { useDirectory } from '../pages/properties/shared';
import { Avatar } from '../ui';

/** Resolve the name and avatar together from the person who logged the activity. */
export function useActivityActor() {
  const { tx } = useI18n();
  const directory = useDirectory();
  const users = useMemo(() => new Map(directory.data?.map((u) => [u.id, u])), [directory.data]);

  return (userId: string | null) => {
    const user = userId ? users.get(userId) : undefined;
    if (user) {
      const name = `${user.firstName} ${user.lastName}`.trim();
      return {
        name,
        avatar: (
          <span className="inline-flex shrink-0 self-start" aria-hidden="true">
            <Avatar name={name} color={user.avatarColor} src={user.avatarUrl} size={30} />
          </span>
        ),
      };
    }

    const Icon = userId ? UserRoundIcon : SettingsIcon;
    const name = !userId ? tx('System', 'Sistema')
      : directory.isSuccess ? tx('Former user', 'Usuario anterior')
      : directory.isError ? tx('User unavailable', 'Usuario no disponible') : '…';
    return {
      name,
      avatar: (
        <span className="inline-flex size-[30px] shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground" aria-hidden="true">
          <Icon className="size-4" />
        </span>
      ),
    };
  };
}
