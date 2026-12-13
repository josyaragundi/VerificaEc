import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./Icons";

export function Modal({
  title,
  close,
  children,
  className = "",
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={"library account-dialog " + className}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const box = e.currentTarget.getBoundingClientRect();
        if (
          e.clientX < box.left ||
          e.clientX > box.right ||
          e.clientY < box.top ||
          e.clientY > box.bottom
        )
          close();
      }}
    >
      <div className="dialog-title">
        <h2>{title}</h2>
        <button aria-label="Cerrar" onClick={close}>
          <Icon name="close" size={21} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
