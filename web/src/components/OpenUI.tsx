import { useMemo, useState, type ReactNode } from "react";
import {
  composeFormText,
  parseOpenUI,
  type OpenAction,
  type OpenField,
  type OpenNode,
} from "./openui.ts";
import { imageSrc } from "../paths.ts";

/**
 * Renderer for ```openui fenced blocks — declarative, interactive cards.
 *
 * The parser (openui.ts) guarantees a small safe vocabulary; this component
 * only draws it. `onPrompt` is provided by live chats; without it (history,
 * knowledge, file previews) the same card renders read-only.
 */
export interface OpenUIProps {
  raw: string;
  streaming?: boolean;
  onPrompt?: (text: string) => void;
  /** Render a text node as markdown (supplied by Markdown.tsx to avoid a cycle). */
  renderText?: (text: string) => ReactNode;
  /** Folder that relative image paths resolve against. */
  base?: string | null;
}

export function OpenUI({ raw, streaming = false, onPrompt, renderText, base }: OpenUIProps) {
  const parsed = useMemo(() => parseOpenUI(raw), [raw]);

  if (!parsed.ok) {
    if (streaming) {
      return (
        <div className="oui-building">
          <span className="h-1.5 w-1.5 rounded-full bg-accent dot-pulse" />
          building card…
        </div>
      );
    }
    return (
      <div className="oui-error">
        <div>card: {parsed.error}</div>
        <pre>{raw.slice(0, 3000)}</pre>
      </div>
    );
  }

  return (
    <div className="oui-root">
      {parsed.nodes.map((node, i) => (
        <NodeView key={i} node={node} onPrompt={onPrompt} renderText={renderText} base={base} />
      ))}
    </div>
  );
}

function NodeView({
  node,
  onPrompt,
  renderText,
  base,
}: {
  node: OpenNode;
  onPrompt?: (text: string) => void;
  renderText?: (text: string) => ReactNode;
  base?: string | null;
}) {
  switch (node.type) {
    case "card":
      return (
        <section className="oui-card">
          {(node.title || node.subtitle) && (
            <header className="oui-card-head">
              {node.title && <div className="oui-card-title">{node.title}</div>}
              {node.subtitle && <div className="oui-card-subtitle">{node.subtitle}</div>}
            </header>
          )}
          {node.children.length > 0 && (
            <div className="oui-card-body">
              {node.children.map((child, i) => (
                <NodeView key={i} node={child} onPrompt={onPrompt} renderText={renderText} base={base} />
              ))}
            </div>
          )}
          {node.actions.length > 0 && (
            <footer className="oui-card-actions">
              {node.actions.map((action, i) => (
                <ActionButton key={i} label={actionLabel(action)} action={action} onPrompt={onPrompt} />
              ))}
            </footer>
          )}
        </section>
      );
    case "row":
      return (
        <div className="oui-row">
          {node.children.map((child, i) => (
            <NodeView key={i} node={child} onPrompt={onPrompt} renderText={renderText} base={base} />
          ))}
        </div>
      );
    case "column":
      return (
        <div className="oui-column">
          {node.children.map((child, i) => (
            <NodeView key={i} node={child} onPrompt={onPrompt} renderText={renderText} base={base} />
          ))}
        </div>
      );
    case "text": {
      const toneClass =
        node.tone === "faint"
          ? "oui-faint"
          : node.tone === "accent"
            ? "oui-accent"
            : node.tone === "muted"
              ? "oui-muted"
              : "";
      return (
        <div className={`oui-text ${toneClass}`}>
          {renderText ? renderText(node.text) : node.text}
        </div>
      );
    }
    case "heading": {
      const Tag = (`h${node.level}` as "h2" | "h3" | "h4");
      return <Tag className="oui-heading">{node.text}</Tag>;
    }
    case "stat":
      return (
        <div className="oui-stat">
          <div className="oui-stat-value">{node.value}</div>
          <div className="oui-stat-label">{node.label}</div>
          {node.hint && <div className="oui-stat-hint">{node.hint}</div>}
        </div>
      );
    case "badge":
      return <span className={`oui-badge oui-badge-${node.tone}`}>{node.text}</span>;
    case "progress": {
      const pct = Math.round((node.value / node.max) * 100);
      return (
        <div className="oui-progress">
          {node.label && (
            <div className="oui-progress-label">
              <span>{node.label}</span>
              <span>{pct}%</span>
            </div>
          )}
          <div className="oui-progress-track">
            <div className="oui-progress-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
      );
    }
    case "table":
      return (
        <div className="oui-table-wrap">
          <table className="oui-table">
            {node.columns.length > 0 && (
              <thead>
                <tr>
                  {node.columns.map((column, i) => (
                    <th key={i}>{column}</th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {node.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "list": {
      const Tag = node.ordered ? "ol" : "ul";
      return (
        <Tag className="oui-list">
          {node.items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </Tag>
      );
    }
    case "divider":
      return <hr className="oui-divider" />;
    case "image":
      return <img className="oui-image" src={imageSrc(node.src, base)} alt={node.alt ?? ""} loading="lazy" />;
    case "buttons":
      return (
        <div className="oui-buttons">
          {node.items.map((item, i) => (
            <ActionButton
              key={i}
              label={item.label}
              action={item.action}
              tone={item.tone}
              onPrompt={onPrompt}
            />
          ))}
        </div>
      );
    case "form":
      return <FormView node={node} onPrompt={onPrompt} />;
    case "tabs":
      return <TabsView node={node} onPrompt={onPrompt} renderText={renderText} base={base} />;
    case "accordion":
      return (
        <div className="oui-accordion">
          {node.sections.map((section, i) => (
            <details key={i} className="oui-details">
              <summary>{section.title}</summary>
              <div className="oui-details-body">
                {section.children.map((child, j) => (
                  <NodeView key={j} node={child} onPrompt={onPrompt} renderText={renderText} base={base} />
                ))}
              </div>
            </details>
          ))}
        </div>
      );
    default:
      return null;
  }
}

function actionLabel(action: OpenAction): string {
  if (action.do === "link") return "Open link";
  if (action.do === "copy") return "Copy";
  const text = action.text.trim();
  if (!text) return "Send";
  return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}

function ActionButton({
  label,
  action,
  tone = "quiet",
  onPrompt,
}: {
  label: string;
  action: OpenAction;
  tone?: "primary" | "quiet";
  onPrompt?: (text: string) => void;
}) {
  const [done, setDone] = useState(false);
  const className = `oui-btn ${tone === "primary" ? "oui-btn-primary" : "oui-btn-quiet"}`;

  if (action.do === "link") {
    return (
      <a className={className} href={action.url} target="_blank" rel="noreferrer noopener">
        {label}
      </a>
    );
  }

  const disabled = action.do === "prompt" && !onPrompt;
  const onClick = () => {
    if (action.do === "copy") {
      navigator.clipboard?.writeText(action.text).catch(() => {});
    } else if (action.do === "prompt" && onPrompt) {
      onPrompt(action.text);
    } else {
      return;
    }
    setDone(true);
    setTimeout(() => setDone(false), 1600);
  };

  return (
    <button
      className={className}
      onClick={onClick}
      disabled={disabled}
      title={disabled ? "Available in a live chat" : undefined}
    >
      {done ? (action.do === "copy" ? "copied ✓" : "sent ✓") : label}
    </button>
  );
}

function FormView({
  node,
  onPrompt,
}: {
  node: Extract<OpenNode, { type: "form" }>;
  onPrompt?: (text: string) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const field of node.fields) initial[field.name] = field.value ?? "";
    return initial;
  });
  const [sent, setSent] = useState(false);
  const disabled = !onPrompt;

  const set = (name: string, value: string) => {
    setValues((prev) => ({ ...prev, [name]: value }));
    setSent(false);
  };

  return (
    <form
      className="oui-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!onPrompt) return;
        onPrompt(composeFormText(node, values));
        setSent(true);
      }}
    >
      {node.fields.map((field) => (
        <FieldView key={field.name} field={field} value={values[field.name] ?? ""} onChange={set} disabled={disabled} />
      ))}
      <div>
        <button className="oui-btn oui-btn-primary" type="submit" disabled={disabled} title={disabled ? "Available in a live chat" : undefined}>
          {sent ? "sent ✓" : node.submitLabel}
        </button>
      </div>
    </form>
  );
}

function FieldView({
  field,
  value,
  onChange,
  disabled,
}: {
  field: OpenField;
  value: string;
  onChange: (name: string, value: string) => void;
  disabled: boolean;
}) {
  const label = field.label || field.name;
  return (
    <label className="oui-field">
      <span className="oui-field-label">{label}</span>
      {field.type === "textarea" ? (
        <textarea
          className="oui-input"
          rows={3}
          placeholder={field.placeholder}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(field.name, e.target.value)}
        />
      ) : field.type === "select" ? (
        <select
          className="oui-input"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(field.name, e.target.value)}
        >
          <option value="">Select…</option>
          {field.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          className="oui-input"
          type="text"
          placeholder={field.placeholder}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(field.name, e.target.value)}
        />
      )}
    </label>
  );
}

function TabsView({
  node,
  onPrompt,
  renderText,
  base,
}: {
  node: Extract<OpenNode, { type: "tabs" }>;
  onPrompt?: (text: string) => void;
  renderText?: (text: string) => ReactNode;
  base?: string | null;
}) {
  const [active, setActive] = useState(0);
  const current = node.tabs[Math.min(active, node.tabs.length - 1)];
  return (
    <div className="oui-tabs">
      <div className="oui-tablist" role="tablist">
        {node.tabs.map((tab, i) => (
          <button
            key={i}
            role="tab"
            aria-selected={i === active}
            className={`oui-tab ${i === active ? "oui-tab-active" : ""}`}
            onClick={() => setActive(i)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className="oui-tabbody" role="tabpanel">
        {current?.children.map((child, i) => (
          <NodeView key={i} node={child} onPrompt={onPrompt} renderText={renderText} base={base} />
        ))}
      </div>
    </div>
  );
}