import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  PlusCircle,
  Sparkles,
  Clock,
  Star,
} from 'lucide-react';
import { api, streamChatMessage } from '../api';
import type {
  Cart,
  ChatCard,
  ChatMessage,
  Dish,
  Order,
  OrderPreview,
  Profile,
  Restaurant,
  ToolTrace,
} from '../types';
import { ToolTraceCard } from './ToolTraceCard';

interface Props {
  token: string;
  profile: Profile;
  orders: Order[];
  llmConfigured: boolean;
  onCartUpdated: (cart: Cart) => void;
  onPreviewUpdated: (preview: OrderPreview | null) => void;
  onOrderUpdated: (order: Order) => void;
}

// Only show full menu cards when the user requests a menu,
// rather than when the agent looks up a menu for recommendations.
function explicitlyRequestsMenu(text: string): boolean {
  const asksForMenu = /\b(menu|menus)\b/i.test(text);
  const asksForSuggestions =
    /\b(recommend|recommendations?|suggest|suggestions?|find|pick|choose|options?|meals?)\b/i.test(text);

  return asksForMenu && !asksForSuggestions;
}

// Decode numeric entities without injecting HTML.
function cleanText(value: string): string {
  return value
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (match, n: string) => {
      const code =
        n[0].toLowerCase() === 'x'
          ? parseInt(n.slice(1), 16)
          : parseInt(n, 10);

      return code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    })
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/\\([*~])/g, '$1');
}

// Render simple bold text and Markdown tables safely.
function MessageText({ value }: { value: string }) {
  const text = cleanText(value);

  const inline = (line: string) =>
    line.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
      part.startsWith('**') && part.endsWith('**') ? (
        <strong key={i}>{part.slice(2, -2)}</strong>
      ) : (
        <React.Fragment key={i}>{part}</React.Fragment>
      )
    );

  const lines = text.split('\n');

  const cells = (line: string) =>
    line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((s) => s.trim());

  const separator = (line: string) =>
    /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);

  const blocks: React.ReactNode[] = [];

  for (let i = 0; i < lines.length; i++) {
    if (
      lines[i].includes('|') &&
      i + 1 < lines.length &&
      separator(lines[i + 1])
    ) {
      const head = cells(lines[i]);
      const rows: string[][] = [];

      i += 2;

      while (i < lines.length && lines[i].includes('|')) {
        rows.push(cells(lines[i]));
        i++;
      }

      i--;

      blocks.push(
        <div key={`table-${i}`} style={{ overflowX: 'auto' }}>
          <table
            style={{
              borderCollapse: 'collapse',
              width: '100%',
              fontSize: '0.85rem',
            }}
          >
            <thead>
              <tr>
                {head.map((c, j) => (
                  <th
                    key={j}
                    style={{
                      textAlign: 'left',
                      padding: 6,
                      borderBottom: '1px solid var(--ink-faint)',
                    }}
                  >
                    {inline(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, j) => (
                <tr key={j}>
                  {row.map((c, k) => (
                    <td
                      key={k}
                      style={{
                        padding: 6,
                        borderBottom: '1px solid var(--ink-faint)',
                      }}
                    >
                      {inline(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    } else {
      blocks.push(
        <div
          key={i}
          style={{ minHeight: lines[i] ? undefined : '0.5em' }}
        >
          {inline(lines[i])}
        </div>
      );
    }
  }

  return <div style={{ overflowWrap: 'anywhere' }}>{blocks}</div>;
}

export const ChatPane: React.FC<Props> = ({
  token,
  profile,
  orders,
  llmConfigured,
  onCartUpdated,
  onPreviewUpdated,
  onOrderUpdated,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [messages, streaming]);

  const starters = [
    `Find spicy ${profile.diet} food under ₹350 in ${profile.city}`,
    profile.allergens.length > 0
      ? `Suggest meals with no ${profile.allergens[0]}`
      : 'Show top-rated South Indian restaurants open now',
    'Order 10 paneer biryanis for the office',
    'Something nice',
  ];

  const handleSend = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();

    if (!text || streaming) return;

    setError(null);
    setInput('');
    setStreaming(true);

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
      tool_calls: [],
      cards: [],
    };

    const asstId = `a-${Date.now()}`;

    const asstMsg: ChatMessage = {
      id: asstId,
      role: 'assistant',
      content: '',
      tool_calls: [],
      cards: [],
    };

    setMessages((prev) => [...prev, userMsg, asstMsg]);

    const patchAssistant = (fn: (m: ChatMessage) => ChatMessage) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === asstId ? fn(m) : m))
      );
    };

    const showFullMenu = explicitlyRequestsMenu(text);

    try {
      await streamChatMessage(token, text, sessionId, {
        onSession: (sid) => setSessionId(sid),

        onToolStart: (trace: ToolTrace) =>
          patchAssistant((m) => ({
            ...m,
            tool_calls: [...m.tool_calls, trace],
          })),

        onToolEnd: (trace: ToolTrace) =>
          patchAssistant((m) => {
            const next = [...m.tool_calls];
            const idx = next.findIndex(
              (t) => t.pending && t.name === trace.name
            );

            if (idx >= 0) next[idx] = trace;
            else next.push(trace);

            return { ...m, tool_calls: next };
          }),

        onCard: (card: ChatCard) => {
          // Menu lookups are often internal steps for recommendations.
          // Do not display every dish from those lookups.
          if (card.type === 'menu' && !showFullMenu) {
            return;
          }

          patchAssistant((m) => ({
            ...m,
            cards: [...m.cards, card],
          }));

          if (card.type === 'cart' && card.data) {
            onCartUpdated(card.data as Cart);
          }

          if (card.type === 'preview' && card.data) {
            onPreviewUpdated(card.data as OrderPreview);
          }

          if (card.type === 'order' && card.data) {
            onOrderUpdated(card.data as Order);
            api.getCart(token).then(onCartUpdated).catch(() => {});
          }
        },

        onDelta: (chunk) =>
          patchAssistant((m) => ({
            ...m,
            content: m.content + chunk,
          })),

        onDone: (payload) =>
          patchAssistant((m) => ({
            ...m,
            id: payload.message_id || m.id,
            content: payload.reply || m.content,
          })),

        onError: (err) => {
          setError(err.message);
          patchAssistant((m) => ({
            ...m,
            content: m.content || `⚠️ ${err.message}`,
          }));
        },
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to send message.'
      );
    } finally {
      setStreaming(false);
    }
  };

  const resetChat = () => {
    setSessionId(null);
    setMessages([]);
    setError(null);
  };

  const renderCard = (card: ChatCard, idx: number) => {
    if (card.type === 'restaurants' && Array.isArray(card.items)) {
      return (
        <div key={idx} className="inline-cards">
          {(card.items as Restaurant[]).map((r) => (
            <div key={r.id} className="mini-card">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 6,
                }}
              >
                <strong style={{ fontSize: '0.84rem' }}>
                  {cleanText(r.name)}
                </strong>
                <span className="tag tag-neutral mono">
                  {cleanText(String(r.id))}
                </span>
              </div>

              <div
                style={{
                  fontSize: '0.76rem',
                  color: 'var(--ink-muted)',
                }}
              >
                {r.cuisine} ·{' '}
                <Star size={11} fill="#e59a00" color="#e59a00" />{' '}
                {r.rating}
              </div>

              <div
                style={{
                  fontSize: '0.75rem',
                  color: 'var(--ink-faint)',
                  display: 'flex',
                  gap: 8,
                }}
              >
                <span>
                  <Clock size={11} /> ~{r.estimated_eta_minutes}m
                </span>
                {r.min_safe_dish_price && (
                  <span>from ₹{r.min_safe_dish_price}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      );
    }

    if (card.type === 'menu' && Array.isArray(card.items)) {
      return (
        <div key={idx} className="inline-cards">
          {(card.items as Dish[]).map((d) => (
            <div key={d.id} className="mini-card">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 6,
                }}
              >
                <strong style={{ fontSize: '0.83rem' }}>
                  {cleanText(d.name)}
                </strong>
                <span
                  className="mono"
                  style={{
                    fontSize: '0.7rem',
                    color: 'var(--ink-faint)',
                  }}
                >
                  {cleanText(String(d.id))}
                </span>
              </div>

              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                <span className={`tag tag-${d.veg_type}`}>
                  {d.veg_type}
                </span>
                {d.jain_friendly && (
                  <span className="tag tag-jain">jain</span>
                )}
                <span className="tag tag-neutral">
                  spice {d.spice_level}/5
                </span>
              </div>

              <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>
                ₹{d.price} · ~{d.estimated_eta_minutes}m
              </div>
            </div>
          ))}
        </div>
      );
    }

    return null;
  };

  return (
    <section className="panel chat-panel" aria-label="Genie AI Chat">
      <div className="chat-header">
        <div>
          <strong
            style={{
              fontSize: '0.96rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Sparkles size={16} color="var(--accent)" /> Genie Assistant
          </strong>

          <div
            style={{
              fontSize: '0.76rem',
              color: 'var(--ink-muted)',
            }}
          >
            Connected via official <span className="mono">/mcp</span>{' '}
            Streamable HTTP tools · Profile: {profile.diet}
            {profile.allergens.length > 0
              ? ` · no ${profile.allergens.join(', ')}`
              : ''}
            {profile.budget ? ` · max ₹${profile.budget}` : ''}
          </div>
        </div>

        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={resetChat}
          disabled={streaming}
        >
          <PlusCircle size={14} /> New chat
        </button>
      </div>

      {orders.length > 0 && (
        <div className="chat-order-status" role="status" aria-live="polite">
          <Clock size={14} /> Latest order <strong>{orders[0].order_id}</strong>:
          <span>{orders[0].status.replace(/_/g, ' ')}</span>
        </div>
      )}

      {!llmConfigured && (
        <div
          className="alert alert-warn"
          style={{ margin: '10px 14px 0' }}
        >
          <span>
            <strong>GROQ_API_KEY not set on server:</strong> live LLM
            replies require a Groq API key in the backend environment.
            You can still use <strong>Browse Menu</strong>,{' '}
            <strong>Live Cart</strong>, <strong>Orders</strong>, and
            the external <strong>/mcp</strong> endpoint immediately!
          </span>
        </div>
      )}

      {error && (
        <div
          className="alert alert-error"
          style={{ margin: '10px 14px 0' }}
        >
          {error}
        </div>
      )}

      <div className="chat-messages" ref={scrollRef}>
        {messages.length === 0 ? (
          <div className="empty-chat">
            <h2>What are you craving in {profile.city}?</h2>
            <p>
              I search restaurants, filter out allergens and incompatible
              diets, check payable totals against your budget, and always
              wait for your explicit confirmation before placing an order.
            </p>

            <div className="prompt-grid">
              {starters.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="prompt-chip"
                  onClick={() => handleSend(s)}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`msg-row ${m.role}`}>
              {m.tool_calls.length > 0 && (
                <div className="tool-trace-list">
                  {m.tool_calls.map((t, i) => (
                    <ToolTraceCard key={`${m.id}-t-${i}`} trace={t} />
                  ))}
                </div>
              )}

              {m.cards.length > 0 &&
                m.cards.map((c, i) => renderCard(c, i))}

              {(m.content || (m.role === 'assistant' && streaming)) && (
                <div className="msg-bubble">
                  <MessageText value={m.content || 'Thinking...'} />
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <form
        className="chat-composer"
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
      >
        <input
          id="chat-input"
          type="text"
          placeholder="Try: spicy veg dinner under ₹300, no peanuts..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={streaming}
        />

        <button
          id="chat-send-btn"
          type="submit"
          className="btn btn-primary"
          disabled={streaming || !input.trim()}
        >
          <Send size={16} />
          {streaming ? 'Working...' : 'Send'}
        </button>
      </form>
    </section>
  );
};
