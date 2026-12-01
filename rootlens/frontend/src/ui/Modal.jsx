import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import Icon from "./Icon";

// One popup at a time. Opening pushes a history entry so the browser's back button closes the popup
// instead of leaving the page. Popup content is a React element that reads live data from context.
const ModalContext = createContext(null);
export const useModal = () => useContext(ModalContext);

export function ModalProvider({ children }) {
  const [modal, setModal] = useState(null);
  const after = useRef(null);
  const counter = useRef(0);

  const isOpen = useRef(false);

  const finish = useCallback(() => {
    isOpen.current = false;
    setModal(null);
    const next = after.current;
    after.current = null;
    if (next) setTimeout(next, 0);
  }, []);

  useEffect(() => {
    const onPop = () => { if (isOpen.current) finish(); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [finish]);

  /** { title, icon, content, wide, side } — `side` opens a detail panel on the right;  opening while another popup is open replaces it. */
  const openModal = useCallback((next) => {
    if (!isOpen.current) {
      history.pushState({ rootlensModal: true }, "");
      isOpen.current = true;
    }
    counter.current += 1;
    setModal({ ...next, key: counter.current });
  }, []);

  /** Closes the popup, then runs `then` (e.g. a navigation) once history has settled. */
  const closeModal = useCallback((then) => {
    after.current = typeof then === "function" ? then : null;
    if (history.state?.rootlensModal) history.back();
    else finish();
  }, [finish]);

  return (
    <ModalContext.Provider value={{ modal, openModal, closeModal }}>
      {children}
      <ModalHost modal={modal} onClose={closeModal} />
    </ModalContext.Provider>
  );
}

function ModalHost({ modal, onClose }) {
  const dialog = useRef(null);
  const title = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    if (modal && !element.open) element.showModal();
    if (!modal && element.open) element.close();
    if (modal) title.current?.focus();
  }, [modal]);

  return (
    <dialog ref={dialog} className={"modal" + (modal?.side ? " modal--side" : modal?.wide ? " modal--wide" : "")} aria-labelledby="modal-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === dialog.current) onClose(); }}>
      {modal && (
        <div className="modal__panel" key={modal.key}>
          <header className="modal__head">
            {modal.icon && <Icon name={modal.icon} size={22} />}
            <h2 id="modal-title" ref={title} tabIndex={-1}>{modal.title}</h2>
            <button type="button" className="modal__close" aria-label="Kapat" onClick={() => onClose()}>
              <Icon name="x" />
            </button>
          </header>
          <div className="modal__body">{modal.content}</div>
        </div>
      )}
    </dialog>
  );
}
