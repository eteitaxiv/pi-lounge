import { useState } from "react";

export function PromptDialog({
  title,
  label,
  initial = "",
  placeholder,
  confirmLabel = "Save",
  onSubmit,
  onClose,
}: {
  title: string;
  label: string;
  initial?: string;
  placeholder?: string;
  confirmLabel?: string;
  onSubmit: (value: string) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <div className="keyboard-dialog fixed inset-0 z-[120] flex items-center justify-center p-4" onMouseDown={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm fade-in" />
      <div
        className="pop-in relative w-full max-w-md rounded-2xl border border-edge bg-elevated p-5 shadow-lift"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="mb-4 text-[14.5px] font-semibold text-ink">{title}</div>
        <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">{label}</label>
        <input
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && value.trim()) onSubmit(value.trim());
            if (e.key === "Escape") onClose();
          }}
          placeholder={placeholder}
          className="h-10 w-full rounded-xl border border-edge bg-surface px-3 text-[13px] text-ink outline-none focus:border-accent/50"
        />
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="rounded-xl px-4 py-2 text-[13px] text-muted hover:text-ink">
            Cancel
          </button>
          <button
            onClick={() => value.trim() && onSubmit(value.trim())}
            className="rounded-xl bg-accent px-4 py-2 text-[13px] font-semibold text-accent-ink"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  title,
  body,
  confirmLabel = "Delete",
  onConfirm,
  onClose,
}: {
  title: string;
  body: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4" onMouseDown={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm fade-in" />
      <div
        className="pop-in relative w-full max-w-md rounded-2xl border border-edge bg-elevated p-5 shadow-lift"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="text-[14.5px] font-semibold text-ink">{title}</div>
        <div className="mt-2 text-[13px] leading-relaxed text-muted">{body}</div>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="rounded-xl px-4 py-2 text-[13px] text-muted hover:text-ink">
            Cancel
          </button>
          <button onClick={onConfirm} className="rounded-xl bg-rose px-4 py-2 text-[13px] font-semibold text-white">
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}