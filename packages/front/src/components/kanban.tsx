import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

export interface KanbanColumn {
  key: string;
  header: ReactNode;
  /** Shown under the header, for example a total. */
  footer?: ReactNode;
}

/**
 * A board of columns whose cards can be dragged to another column, with a mouse, a finger (press and hold)
 * or the keyboard (space, arrows, space). Built on dnd-kit.
 */
export function Kanban<T>({
  columns,
  items,
  columnOf,
  itemKey,
  renderCard,
  href,
  canDrag = () => true,
  onMove,
  emptyText,
}: {
  columns: KanbanColumn[];
  items: T[];
  columnOf: (item: T) => string;
  itemKey: (item: T) => string;
  renderCard: (item: T) => ReactNode;
  href?: (item: T) => string;
  canDrag?: (item: T) => boolean;
  onMove: (item: T, toColumn: string) => void;
  emptyText?: string;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );
  const [active, setActive] = useState<T | null>(null);
  const end = (e: DragEndEvent) => {
    setActive(null);
    const item = items.find((i) => itemKey(i) === e.active.id);
    const to = e.over?.id as string | undefined;
    if (item && to && to !== columnOf(item)) onMove(item, to);
  };
  return (
    <DndContext
      sensors={sensors}
      onDragStart={(e) => setActive(items.find((i) => itemKey(i) === e.active.id) ?? null)}
      onDragEnd={end}
      onDragCancel={() => setActive(null)}
    >
      <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-4 md:mx-0 md:snap-none md:px-0">
        {columns.map((col) => {
          const cards = items.filter((i) => columnOf(i) === col.key);
          return (
            <Column key={col.key} id={col.key} dragging={!!active}>
              <div className="flex items-center justify-between gap-2 px-1 pb-2">
                <div className="min-w-0">{col.header}</div>
                <span className="text-xs text-muted-foreground tabular-nums">{cards.length}</span>
              </div>
              {col.footer && <div className="px-1 pb-2 text-xs text-muted-foreground">{col.footer}</div>}
              <div className="flex min-h-16 flex-col gap-2">
                {cards.map((c) => (
                  <Card key={itemKey(c)} id={itemKey(c)} disabled={!canDrag(c)} href={href?.(c)}>
                    {renderCard(c)}
                  </Card>
                ))}
                {cards.length === 0 && emptyText && <div className="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">{emptyText}</div>}
              </div>
            </Column>
          );
        })}
      </div>
      <DragOverlay dropAnimation={null}>
        {active ? <div className="rotate-1 rounded-lg border bg-card p-3 text-sm shadow-lg">{renderCard(active)}</div> : null}
      </DragOverlay>
    </DndContext>
  );
}

function Column({ id, dragging, children }: { id: string; dragging: boolean; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex w-[78vw] shrink-0 snap-start flex-col rounded-xl border bg-muted/50 p-2 transition-colors sm:w-72',
        dragging && 'border-dashed',
        isOver && 'border-brand bg-accent',
      )}
    >
      {children}
    </div>
  );
}

function Card({ id, disabled, href, children }: { id: string; disabled: boolean; href?: string; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id, disabled });
  const cls = cn(
    'block rounded-lg border bg-card p-3 text-sm text-inherit no-underline shadow-xs transition-shadow hover:shadow-md',
    !disabled && 'cursor-grab touch-manipulation active:cursor-grabbing',
    isDragging && 'opacity-40',
  );
  return href ? (
    <Link ref={setNodeRef} to={href} className={cls} {...attributes} {...listeners}>
      {children}
    </Link>
  ) : (
    <div ref={setNodeRef} className={cls} {...attributes} {...listeners}>
      {children}
    </div>
  );
}
