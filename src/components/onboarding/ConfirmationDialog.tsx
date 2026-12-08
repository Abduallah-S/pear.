import { X } from 'lucide-react';
import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';

interface ConfirmationDialogProps {
  title: string;
  description: string;
  confirmLabel: string;
  busy: boolean;
  confirmDisabled?: boolean;
  error?: string | null;
  children?: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmationDialog({
  title,
  description,
  confirmLabel,
  busy,
  confirmDisabled,
  error,
  children,
  onCancel,
  onConfirm,
}: ConfirmationDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement;
    element?.showModal();
    cancel.current?.focus();
    return () => {
      element?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto overscroll-contain rounded-[var(--pear-radius-panel)] border border-[var(--pear-border)] bg-[var(--pear-cream)] p-5 text-[var(--pear-ink)] shadow-xl backdrop:bg-slate-900/45 sm:p-6"
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <h2
          id={titleId}
          className="text-xl font-semibold text-[var(--pear-forest)]"
        >
          {title}
        </h2>
        <button
          type="button"
          className="ghost-button min-w-11"
          aria-label="Close"
          disabled={busy}
          onClick={onCancel}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <p id={descriptionId}>{description}</p>
      {children}
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-800">
          {error}
        </p>
      )}
      {busy && (
        <p role="status" className="mt-3 text-sm">
          Saving changes…
        </p>
      )}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          ref={cancel}
          type="button"
          className="ghost-button justify-center"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="button"
          className="primary-button compact !mb-0 justify-center"
          disabled={busy || confirmDisabled}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
