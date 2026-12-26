import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Wrench, ShieldAlert, CheckCircle2, Loader2 } from 'lucide-react';
import type { ToolTrace } from '../types';

export const ToolTraceCard: React.FC<{ trace: ToolTrace }> = ({ trace }) => {
  const [open, setOpen] = useState(false);

  return (
    <div className="tool-trace">
      <button type="button" className="tool-trace-head" onClick={() => setOpen((o) => !o)}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 600 }}>
          {trace.pending ? (
            <Loader2 size={14} className="spin" color="var(--accent)" />
          ) : trace.blocked_by_gate || trace.is_error ? (
            <ShieldAlert size={14} color="var(--nonveg)" />
          ) : (
            <CheckCircle2 size={14} color="var(--veg)" />
          )}
          <Wrench size={12} color="var(--ink-faint)" />
          <span className="mono">{trace.name.replace(/_/g, ' ')}</span>
          {trace.blocked_by_gate && <span className="tag tag-nonveg">gate blocked</span>}
          {!trace.blocked_by_gate && trace.is_error && <span className="tag tag-egg">rejected</span>}
          {trace.pending && <span className="tag tag-neutral">calling /mcp...</span>}
        </span>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      </button>
      {open && (
        <pre>{JSON.stringify({ arguments: trace.arguments, result: trace.result ?? 'pending...' }, null, 2)}</pre>
      )}
    </div>
  );
};

