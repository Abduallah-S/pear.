import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { Copy, Link, X } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AuthModal } from '../../lib/storage/AuthModal';

interface SharingAccess {
  client: SupabaseClient | null;
  session: Session | null;
  authReady: boolean;
  offline: boolean;
  error: string | null;
  onClose: () => void;
}

interface SharedTripEntryProps extends SharingAccess {
  onRetry: () => void;
}

interface ShareTripDialogProps extends SharingAccess {
  busy: boolean;
  link: string | null;
  onCreate: () => void;
}

interface SharingDialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

function SharingDialog({ title, onClose, children }: SharingDialogProps) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-900/45"
    >
      <header className="mb-3 flex items-center justify-between gap-3">
        <h2 id={titleId} className="text-xl font-bold">
          {title}
        </h2>
        <button
          type="button"
          className="ghost-button min-w-11"
          aria-label="Close"
          onClick={onClose}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="grid gap-3">{children}</div>
    </dialog>
  );
}

export function ShareTripButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="inline-flex min-h-11 items-center gap-2 rounded-[10px] bg-[#e7f2e7] px-3 text-sm font-bold text-[#315d3b]"
      onClick={onClick}
    >
      <Link size={16} aria-hidden="true" />
      Share trip
    </button>
  );
}

export function SharedTripEntry({
  client,
  session,
  authReady,
  offline,
  error,
  onRetry,
  onClose,
}: SharedTripEntryProps) {
  let content: ReactNode;
  if (!client) {
    content = <p role="alert">Trip sharing is unavailable on this site.</p>;
  } else if (offline) {
    content = (
      <p role="status">Connect to the internet to open the shared trip.</p>
    );
  } else if (!authReady) {
    content = <p role="status">Checking your sign-in…</p>;
  } else if (error) {
    content = (
      <>
        <p role="alert" className="text-red-800">
          {error}
        </p>
        <button
          type="button"
          className="ghost-button justify-self-start"
          onClick={onRetry}
        >
          Try again
        </button>
      </>
    );
  } else if (!session) {
    content = (
      <>
        <p>Sign in to edit this trip with everyone who has its link.</p>
        <AuthModal client={client} session={null} />
      </>
    );
  } else {
    content = <p role="status">Opening the shared trip…</p>;
  }

  return (
    <SharingDialog title="Open shared trip" onClose={onClose}>
      {content}
    </SharingDialog>
  );
}

function EditLink({ link }: { link: string }) {
  const fieldId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState('');

  async function copyLink() {
    if (navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(link);
        setNotice('Edit link copied.');
        return;
      } catch {
        // Select the link so it can be copied manually.
      }
    }
    field.current?.focus();
    field.current?.select();
    setNotice('Copy the selected link to share it.');
  }

  return (
    <div className="grid min-w-0 gap-2">
      <label htmlFor={fieldId} className="text-sm font-semibold">
        Edit link
      </label>
      <input
        ref={field}
        id={fieldId}
        readOnly
        value={link}
        onFocus={(event) => event.currentTarget.select()}
        className="min-h-11 min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-base"
      />
      <button
        type="button"
        className="primary-button compact justify-self-start"
        onClick={() => void copyLink()}
      >
        <Copy size={16} aria-hidden="true" /> Copy edit link
      </button>
      {notice && (
        <p role="status" className="text-sm text-green-900">
          {notice}
        </p>
      )}
    </div>
  );
}

export function ShareTripDialog({
  client,
  session,
  authReady,
  offline,
  busy,
  error,
  link,
  onCreate,
  onClose,
}: ShareTripDialogProps) {
  let content: ReactNode;
  if (link) {
    content = <EditLink key={link} link={link} />;
  } else if (!client) {
    content = <p role="alert">Trip sharing is unavailable on this site.</p>;
  } else if (offline) {
    content = (
      <p role="status">Connect to the internet to create an edit link.</p>
    );
  } else if (!authReady) {
    content = <p role="status">Checking your sign-in…</p>;
  } else if (!session) {
    content = <AuthModal client={client} session={null} />;
  } else {
    content = (
      <button
        type="button"
        disabled={busy}
        className="primary-button compact justify-self-start"
        onClick={onCreate}
      >
        {busy ? 'Creating link…' : 'Create edit link'}
      </button>
    );
  }

  return (
    <SharingDialog title="Share trip" onClose={onClose}>
      {client && (
        <p>
          Anyone who signs in with this link can edit the trip live and forward
          the link.
        </p>
      )}
      {error && (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      )}
      {content}
      {client && session && (
        <AuthModal key={session.user.id} client={client} session={session} />
      )}
    </SharingDialog>
  );
}
