// src/components/admin/DraftOrderManager.tsx
// The draft order (PLAN RH15; rules in server/draft/order.ts): loads the saved order, warns about
// unsaved drags, and locks once the draft starts.
"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Gavel, GripVertical, Loader2, Lock, RotateCcw, Save } from "lucide-react";
import type { DraftOrder, DraftOrderTeam } from "@/server/draft/order";
import { 
  DndContext, 
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  DragEndEvent,
  type Announcements,
} from '@dnd-kit/core';
import { 
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

function SortableTeamRow({ team, pickNumber, rankLabel, locked }: { team: DraftOrderTeam; pickNumber: number; rankLabel: string; locked: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: team.teamId, disabled: locked });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 10 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex items-center gap-3 sm:gap-4 p-3 bg-white border rounded-xl shadow-sm transition-colors ${isDragging ? 'border-blue-500 shadow-md opacity-90' : 'border-slate-200 hover:border-slate-300'}`}
    >
      {locked ? (
        <Lock size={16} className="ml-1 shrink-0 text-slate-400" aria-hidden />
      ) : (
        // touch-none stops the browser scrolling instead of dragging; the padding makes a 40px target.
        <div
          {...attributes}
          {...listeners}
          aria-label={`Move ${team.teamName}`}
          className="cursor-grab active:cursor-grabbing p-3 -ml-2 text-slate-400 hover:text-blue-600 transition-colors touch-none"
        >
          <GripVertical size={20} />
        </div>
      )}
      <div className="flex items-center justify-center w-8 h-8 shrink-0 rounded bg-slate-100 text-slate-600 font-black text-sm">{pickNumber}</div>
      <div className="flex-1 min-w-0">
        <p className="font-bold text-slate-900 truncate">{team.teamName}</p>
        <p className="text-xs text-slate-500 truncate">{team.rank === null ? `No ${rankLabel}` : `${rankLabel}: ${team.rank}`}</p>
      </div>
    </div>
  );
}

const sameOrder = (a: DraftOrderTeam[], b: DraftOrderTeam[]) => a.length === b.length && a.every((t, i) => t.teamId === b[i].teamId);

export default function DraftOrderManager() {
  const [order, setOrder] = useState<DraftOrder | null>(null);
  const [teams, setTeams] = useState<DraftOrderTeam[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(TouchSensor, { activationConstraint: { delay: 100, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const apply = useCallback((data: DraftOrder) => {
    setOrder(data);
    setTeams(data.teams);
  }, []);

  useEffect(() => {
    fetchOrder().then(apply);
  }, [apply]);

  const dirty = order !== null && !sameOrder(teams, order.teams);

  // Leaving the page (refresh, close, typed URL) with unsaved drags asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (active.id !== over?.id) {
      setMessage(null);
      setTeams((items) => {
        const oldIndex = items.findIndex((i) => i.teamId === active.id);
        const newIndex = items.findIndex((i) => i.teamId === over?.id);
        return arrayMove(items, oldIndex, newIndex);
      });
    }
  };

  const handleSave = async () => {
    if (!order) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch('/api/admin/draft-order', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year: order.year, orderedTeamIds: teams.map((t) => t.teamId) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save the draft order.');
      apply(await fetchOrder());
      setMessage({ ok: true, text: `The ${order.year} draft order is saved.` });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'Could not save the draft order.' });
    } finally {
      setSaving(false);
    }
  };

  // Screen readers hear team names and slots, not internal ids.
  const name = (id: string | number) => teams.find((t) => t.teamId === id)?.teamName ?? 'Team';
  const slotOf = (id: string | number) => teams.findIndex((t) => t.teamId === id) + 1;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${name(active.id)}, pick ${slotOf(active.id)}.`,
    onDragOver: ({ active, over }) => (over ? `${name(active.id)} is over pick ${slotOf(over.id)}.` : undefined),
    onDragEnd: ({ active, over }) => (over ? `${name(active.id)} dropped at pick ${slotOf(over.id)}.` : undefined),
    onDragCancel: ({ active }) => `${name(active.id)} put back.`,
  };

  if (!order) return <div className="flex justify-center py-12"><Loader2 className="animate-spin text-slate-300" /></div>;

  const status = order.locked
    ? { icon: Lock, text: `Locked: the ${order.year} draft has started.` }
    : dirty
      ? { icon: AlertTriangle, text: 'Unsaved changes.' }
      : order.saved
        ? { icon: CheckCircle2, text: 'Saved. The order locks when the draft opens.' }
        : { icon: AlertTriangle, text: `Not saved yet. This is the ${order.standingsYear} ${order.rankSource === 'final' ? 'final' : 'season'} ranks, reversed.` };
  const StatusIcon = status.icon;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden max-w-3xl">
      <div className="px-4 sm:px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center gap-3">
        <div className="w-8 h-8 bg-blue-100 rounded-lg hidden sm:flex items-center justify-center">
          <Gavel size={16} className="text-blue-600" />
        </div>
        <div>
          <h2 className="font-black text-slate-900 uppercase tracking-tight">{order.year} Draft Order</h2>
          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-slate-700">
            <StatusIcon size={14} className="shrink-0" aria-hidden />
            {status.text}
          </p>
        </div>
      </div>

      <div className="p-4 sm:p-6 bg-slate-50/50">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd} accessibility={{ announcements }}>
          <SortableContext items={teams.map((t) => t.teamId)} strategy={verticalListSortingStrategy}>
            <div className="space-y-2">
              {teams.map((team, idx) => (
                <SortableTeamRow key={team.teamId} team={team} pickNumber={idx + 1} rankLabel={`${order.standingsYear} ${order.rankSource === 'final' ? 'final' : 'season'} rank`} locked={order.locked} />
              ))}
            </div>
          </SortableContext>
        </DndContext>

        {message && (
          <p role={message.ok ? 'status' : 'alert'} className={`mt-4 flex items-center gap-1.5 rounded-xl border p-3 text-sm ${message.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-800'}`}>
            {message.ok ? <CheckCircle2 size={16} className="shrink-0" aria-hidden /> : <AlertTriangle size={16} className="shrink-0" aria-hidden />}
            {message.text}
          </p>
        )}

        {!order.locked && (
          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
            <button
              onClick={handleSave}
              disabled={saving || teams.length === 0 || (order.saved && !dirty)}
              className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold py-3.5 rounded-xl flex items-center justify-center gap-2 transition-all shadow-sm"
            >
              {saving ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />}
              {saving ? 'Saving...' : 'Save draft order'}
            </button>
            {dirty && (
              <button
                onClick={() => setTeams(order.teams)}
                disabled={saving}
                className="flex h-12 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw size={16} aria-hidden /> {order.saved ? 'Back to saved order' : 'Back to standings order'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

async function fetchOrder(): Promise<DraftOrder> {
  const res = await fetch('/api/admin/draft-order');
  return res.json();
}
