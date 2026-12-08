import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import './AddStopSlideout.css';

interface AddStopSlideoutProps {
  dayNumber: number;
  children: ReactNode;
}

export interface AddStopSlideoutHandle {
  open: () => void;
}

export const AddStopSlideout = forwardRef<
  AddStopSlideoutHandle,
  AddStopSlideoutProps
>(function AddStopSlideout({ dayNumber, children }, ref) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [hasOpened, setHasOpened] = useState(false);

  function openDialog() {
    if (!dialog.current?.open) dialog.current?.showModal();
    setHasOpened(true);
  }

  useImperativeHandle(ref, () => ({
    open: openDialog,
  }));

  return (
    <div>
      <button
        type="button"
        className="primary-button compact"
        aria-haspopup="dialog"
        aria-controls="add-stop-dialog"
        onClick={openDialog}
      >
        Add a stop
      </button>
      <dialog
        ref={dialog}
        id="add-stop-dialog"
        className="add-stop-dialog discovery-dialog"
        aria-labelledby="add-stop-title"
        onCancel={() => dialog.current?.close()}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
      >
        <div className="discovery-dialog-header">
          <h2 id="add-stop-title" className="text-xl font-bold">
            Find places · Day {dayNumber}
          </h2>
          <button
            type="button"
            className="ghost-button"
            onClick={() => dialog.current?.close()}
          >
            Close
          </button>
        </div>
        <div className="discovery-dialog-body">{hasOpened && children}</div>
      </dialog>
    </div>
  );
});
