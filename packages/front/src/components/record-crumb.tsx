import { ArrowLeftIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useI18n } from '../i18n';

/**
 * Where a record page sits, and the way back from it.
 * Desktop: a clear trail whose first step reads as a link back to the list.
 * Phone: a real Back button, which returns to where the person came from (the list keeps its filters),
 * or to the list itself when the page was opened directly.
 */
export function RecordCrumb({ to, parent, current, currentClassName }: { to: string; parent: string; current: ReactNode; currentClassName?: string }) {
  const { tx } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const back = () => {
    if (location.key !== 'default') navigate(-1);
    else navigate(to);
  };
  return (
    <div className="mb-3">
      <div className="flex min-w-0 items-center gap-2 md:hidden">
        <Button variant="outline" size="sm" className="h-9 shrink-0 gap-1.5 px-3" onClick={back}>
          <ArrowLeftIcon className="size-4" aria-hidden />
          {tx('Back', 'Atrás')}
        </Button>
        <span className="min-w-0 truncate text-sm text-muted-foreground">
          <Link to={to} className="font-medium text-foreground/80 underline-offset-4 hover:underline">{parent}</Link>
        </span>
      </div>
      <Breadcrumb className="hidden md:block">
        <BreadcrumbList className="text-[0.9375rem] sm:gap-2">
          <BreadcrumbItem>
            <Link
              to={to}
              className="-ml-2 inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-medium text-primary transition-colors hover:bg-primary/10"
            >
              <ArrowLeftIcon className="size-4" aria-hidden />
              {parent}
            </Link>
          </BreadcrumbItem>
          <BreadcrumbSeparator className="[&>svg]:size-4" />
          <BreadcrumbItem>
            <BreadcrumbPage className={cn('font-semibold text-foreground', currentClassName)}>{current}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
    </div>
  );
}
