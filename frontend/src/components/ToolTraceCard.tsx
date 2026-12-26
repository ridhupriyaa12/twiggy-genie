import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Wrench,
  ShieldAlert,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import type { ToolTrace } from '../types';

const toolLabels: Record<string, string> = {
  search_restaurants: 'Search restaurants',
  get_menu: 'View menu',
  add_to_cart: 'Add to cart',
  remove_from_cart: 'Remove from cart',
  view_cart: 'View cart',
  get_cart: 'View cart',
  clear_cart: 'Clear cart',
  preview_order: 'Preview order',
  place_order: 'Place order',
  track_order: 'Track order',
  get_order_history: 'View order history',
};

function getToolLabel(name: string): string {
  if (toolLabels[name]) return toolLabels[name];

  const readable = name.replace(/_/g, ' ').trim();
  return readable
    ? readable.charAt(0).toUpperCase() + readable.slice(1)
    : 'Tool activity';
}

export const ToolTraceCard: React.FC<{ trace: ToolTrace }> = ({ trace }) => {
  const [open, setOpen] = useState(false);
  const blocked = Boolean(trace.blocked_by_gate);
  const failed = Boolean(trace.is_error);

  const status = trace.pending
    ? 'Running'
    : blocked
      ? 'Blocked'
      : failed
        ? 'Tool error'
        : 'Completed';

  return (
    <div className="tool-trace">
      <button
        type="button"
        className="tool-trace-head"
        aria-expanded={open}
        onClick={() => setOpen((previous) => !previous)}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 7,
            flexWrap: 'wrap',
            fontWeight: 600,
          }}
        >
          {trace.pending ? (
            <Loader2 size={14} className="spin" color="var(--accent)" />
          ) : blocked || failed ? (
            <ShieldAlert size={14} color="var(--nonveg)" />
          ) : (
            <CheckCircle2 size={14} color="var(--veg)" />
          )}

          <Wrench size={12} color="var(--ink-faint)" />
          <span>{getToolLabel(trace.name)}</span>
          <span
            className={
              trace.pending
                ? 'tag tag-neutral'
                : blocked
                  ? 'tag tag-nonveg'
                  : failed
                    ? 'tag tag-egg'
                    : 'tag tag-neutral'
            }
          >
            {status}
          </span>
        </span>

        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      </button>

      {open && (
        <pre>
          {JSON.stringify(
            {
              tool: trace.name,
              arguments: trace.arguments,
              result: trace.result ?? (trace.pending ? 'Pending' : null),
            },
            null,
            2,
          )}
        </pre>
      )}
    </div>
  );
};

