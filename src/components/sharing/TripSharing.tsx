import type { Session, SupabaseClient } from '@supabase/supabase-js';
import {
  AlertTriangle,
  Copy,
  Laptop,
  LogOut,
  Radio,
  Share2,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AuthModal } from '../../lib/storage/AuthModal';
import type { SharedStatusSummary } from '../../lib/storage/sharedTrip';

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
  status?: SharedStatusSummary;
  onCreate: () => void;
}

interface LeaveSharedTripDialogProps {
  isHost: boolean;
  offline: boolean;
  canSaveCopy: boolean;
  isSavedToAccount: boolean;
  savingCopy: boolean;
  onSaveCopy: () => void;
  onConfirmLeave: () => void;
  onClose: () => void;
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
      <div className="grid gap-4">{children}</div>
    </dialog>
  );
}

export function TripSyncStatus({
  hasEditLink,
  status,
  onLeave,
}: {
  hasEditLink: boolean;
  status?: SharedStatusSummary;
  onLeave?: () => void;
}) {
  if (!hasEditLink) {
    return (
      <p
        role="status"
        className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700"
      >
        <Laptop size={14} aria-hidden="true" />
        <span>Local itinerary · Only on this device</span>
      </p>
    );
  }

  if (!status) return null;

  const toneStyles = {
    live: 'border-emerald-200 bg-emerald-50 text-emerald-950',
    active: 'border-slate-200 bg-white text-slate-900',
    warning: 'border-amber-300 bg-amber-50 text-amber-950',
    offline: 'border-slate-300 bg-slate-100 text-slate-800',
  }[status.tone];

  const leaveButtonStyles = {
    live: 'border-emerald-300 text-emerald-950 hover:bg-emerald-100/70',
    active: 'border-slate-300 text-slate-900 hover:bg-slate-100',
    warning: 'border-amber-300 text-amber-950 hover:bg-amber-100/70',
    offline: 'border-slate-300 text-slate-800 hover:bg-slate-200/70',
  }[status.tone];

  const Icon = {
    live: Radio,
    active: Users,
    warning: AlertTriangle,
    offline: WifiOff,
  }[status.tone];

  return (
    <div
      className={`flex max-w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border px-3 py-2 text-sm ${toneStyles}`}
    >
      <div role="status" className="flex min-w-0 flex-col gap-0.5">
        <div className="flex items-center gap-2 font-semibold">
          <Icon size={15} className="shrink-0" aria-hidden="true" />
          <span>{status.label}</span>
        </div>
        {status.detail && (
          <p className="text-xs leading-snug opacity-90">{status.detail}</p>
        )}
      </div>
      {onLeave && (
        <button
          type="button"
          aria-label="Leave shared trip"
          className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border bg-white/90 px-2.5 py-1 text-xs font-bold transition-colors ${leaveButtonStyles}`}
          onClick={onLeave}
        >
          <LogOut size={13} aria-hidden="true" />
          <span>Leave</span>
        </button>
      )}
    </div>
  );
}

export function LeaveSharedTripDialog({
  isHost,
  offline,
  canSaveCopy,
  isSavedToAccount,
  savingCopy,
  onSaveCopy,
  onConfirmLeave,
  onClose,
}: LeaveSharedTripDialogProps) {
  return (
    <SharingDialog title="Leave shared trip?" onClose={onClose}>
      {isHost ? (
        <div className="grid gap-2 text-sm text-slate-700">
          <p>
            You will return to your local device itinerary. Any edits made in
            this shared link are not on that local copy unless you save a copy
            to your account first.
          </p>
          <p>
            The shared link stays active for your collaborator, and they will
            see that you left. You can reopen the link anytime to rejoin.
          </p>
        </div>
      ) : (
        <div className="grid gap-2 text-sm text-slate-700">
          <p>
            You will disconnect from this shared link and stop receiving live
            updates. Your collaborator will see that you left.
          </p>
          <p>
            If you want to keep your own version of this itinerary, save a copy
            to your account before leaving.
          </p>
        </div>
      )}
      {isSavedToAccount ? (
        <p className="text-sm font-medium text-emerald-900">
          Saved to your account.
        </p>
      ) : (
        canSaveCopy && (
          <button
            type="button"
            className="ghost-button justify-self-start"
            disabled={offline || savingCopy}
            onClick={onSaveCopy}
          >
            {savingCopy ? 'Saving copy…' : 'Save copy to account'}
          </button>
        )
      )}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <button type="button" className="ghost-button" onClick={onClose}>
          Stay on trip
        </button>
        <button
          type="button"
          className="primary-button compact !mb-0"
          onClick={onConfirmLeave}
        >
          Leave shared trip
        </button>
      </div>
    </SharingDialog>
  );
}

export function ShareTripButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="ghost-button"
      onClick={onClick}
    >
      <Share2 size={14} aria-hidden="true" />
      <span>Share</span>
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
        className="primary-button compact mt-2 justify-self-start"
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
  status,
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
        className="primary-button compact mt-2 justify-self-start"
        onClick={onCreate}
      >
        {busy ? 'Creating link…' : 'Create edit link'}
      </button>
    );
  }

  return (
    <SharingDialog title="Share trip" onClose={onClose}>
      {client && (
        <p>Anyone with the link can edit this trip.</p>
      )}
      {link && status && <TripSyncStatus hasEditLink status={status} />}
      {error && (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      )}
      {content}
    </SharingDialog>
  );
}
