import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";

export function Dialog({
  title,
  onClose,
  children,
  onSave,
  submitLabel = "保存",
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  onSave?: (form: FormData) => Promise<boolean | void>;
  submitLabel?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const node = dialog.current;
    const previousFocus = document.activeElement;
    node?.showModal();
    return () => {
      node?.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected)
        previousFocus.focus();
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onSave || pending) return;
    const data = new FormData(event.currentTarget);
    setError("");
    setPending(true);
    try {
      if ((await onSave(data)) !== false) onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : "操作失败");
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={headingId}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onClose();
      }}
    >
      <form
        onSubmit={submit}
        onChange={() => {
          if (error) setError("");
        }}
      >
        <header className="dialog-header">
          <h2 id={headingId}>{title}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="关闭弹窗"
            disabled={pending}
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <div className="dialog-body">
          <fieldset disabled={pending}>{children}</fieldset>
          {error && (
            <p className="notice error" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer className="dialog-footer">
          <button type="button" disabled={pending} onClick={onClose}>
            {onSave ? "取消" : "关闭"}
          </button>
          {onSave && (
            <button type="submit" className="primary" disabled={pending}>
              {pending ? "保存中…" : submitLabel}
            </button>
          )}
        </footer>
      </form>
    </dialog>
  );
}
