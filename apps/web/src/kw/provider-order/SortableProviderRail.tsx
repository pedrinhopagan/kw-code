import {
  DndContext,
  type DragEndEvent,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { ReactNode } from "react";
import { cn } from "~/lib/utils";

export function SortableProviderRail(props: {
  ids: ReadonlyArray<string>;
  onReorder:
    | ((visibleIds: ReadonlyArray<string>, activeId: string, overId: string) => void)
    | undefined;
  renderItem: (id: string) => ReactNode;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  if (!props.onReorder) {
    return props.ids.map((id) => props.renderItem(id));
  }
  const onReorder = props.onReorder;
  const handleDragEnd = (event: DragEndEvent) => {
    if (event.over === null) return;
    onReorder(props.ids, String(event.active.id), String(event.over.id));
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis, restrictToParentElement]}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={[...props.ids]} strategy={verticalListSortingStrategy}>
        {props.ids.map((id) => (
          <SortableProviderItem key={id} id={id}>
            {props.renderItem(id)}
          </SortableProviderItem>
        ))}
      </SortableContext>
    </DndContext>
  );
}

function SortableProviderItem(props: { id: string; children: ReactNode }) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: props.id,
  });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      className={cn("w-full", isDragging && "relative z-40 opacity-80")}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      {props.children}
    </div>
  );
}
