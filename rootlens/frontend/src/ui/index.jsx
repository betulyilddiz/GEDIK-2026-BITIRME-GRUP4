import { useLayoutEffect, useRef, useState } from "react";
import Icon, { toneIcon } from "./Icon";

/**
 * A card. With `onOpen` the whole card is clickable (except inner buttons/links) and shows "Ayrıntı ›",
 * which is also the keyboard target.
 */
export function Card({ title, icon, onOpen, hint = "Ayrıntı", className = "", delay = 0, children, headExtra, label }) {
  const open = (event) => {
    if (!onOpen) return;
    if (event.target.closest("button, a, select, input, textarea, [data-stop]")) return;
    onOpen();
  };
  return (
    <section className={`card enter${onOpen ? " card--click" : ""} ${className}`} style={{ "--delay": `calc(${delay} * var(--stagger))` }}
      onClick={open} aria-label={label}>
      {(title || onOpen || headExtra) && (
        <header className="card__head">
          {icon && <Icon name={icon} />}
          {title && <h2 className="card__title">{title}</h2>}
          {headExtra}
          {onOpen && (
            <button type="button" className="card__hint" onClick={onOpen} aria-label={`${title || "Kart"}: ayrıntıyı aç`}>
              {hint} <Icon name="chevron-right" size={14} />
            </button>
          )}
        </header>
      )}
      {children}
    </section>
  );
}

export function Button({ variant = "secondary", size, icon, iconRight, block, children, className = "", ...rest }) {
  const classes = ["btn", variant !== "secondary" && `btn--${variant}`, size && `btn--${size}`, block && "btn--block", className].filter(Boolean).join(" ");
  return (
    <button type="button" className={classes} {...rest}>
      {icon && <Icon name={icon} size={18} />}
      {children}
      {iconRight && <Icon name={iconRight} size={18} />}
    </button>
  );
}

export function LinkButton({ variant = "secondary", size, icon, children, className = "", ...rest }) {
  const classes = ["btn", variant !== "secondary" && `btn--${variant}`, size && `btn--${size}`, className].filter(Boolean).join(" ");
  return <a className={classes} {...rest}>{icon && <Icon name={icon} size={18} />}{children}</a>;
}

/** Status chip: colour + icon + word, never colour alone. */
export function Chip({ tone = "none", icon, children, size, title }) {
  return (
    <span className={`chip ${tone}${size === "lg" ? " chip--lg" : ""}`} title={title}>
      <Icon name={icon || toneIcon[tone] || "info"} size={size === "lg" ? 18 : 15} strokeWidth={2.5} />
      {children}
    </span>
  );
}

export function Banner({ tone = "accent", icon, children, action }) {
  return (
    <div className={`banner ${tone}`} role={tone === "bad" ? "alert" : "status"}>
      <Icon name={icon || (tone === "good" ? "check" : tone === "accent" ? "info" : "alert")} />
      <div className="banner__body">{children}</div>
      {action && <div className="banner__action">{action}</div>}
    </div>
  );
}

export function EmptyState({ icon = "sparkle", title, text, action }) {
  return (
    <div className="empty enter">
      <span className="empty__icon"><Icon name={icon} size={30} /></span>
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

export function Skeleton({ width = "100%", height = 18, radius }) {
  return <span className="skeleton" style={{ display: "block", width, height, borderRadius: radius }} aria-hidden="true" />;
}

export function LoadingCard({ lines = 3 }) {
  return (
    <section className="card" aria-busy="true" aria-label="Yükleniyor">
      <Skeleton width="40%" height={20} />
      {Array.from({ length: lines }, (_, i) => <Skeleton key={i} height={i === 0 ? 90 : 16} width={i === lines - 1 ? "70%" : "100%"} />)}
    </section>
  );
}

/** Segmented control with a sliding thumb. options: [{ value, label }] */
export function Segmented({ options, value, onChange, label }) {
  const wrap = useRef(null);
  const [thumb, setThumb] = useState(null);
  useLayoutEffect(() => {
    const active = wrap.current?.querySelector('[aria-pressed="true"]');
    if (active) setThumb({ x: active.offsetLeft - 4, w: active.offsetWidth });
  }, [value, options.length]);
  return (
    <div className="segmented" role="group" aria-label={label} ref={wrap}>
      {thumb && <span className="segmented__thumb" style={{ width: thumb.w, transform: `translateX(${thumb.x}px)` }} />}
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** steps: [{ label }]; `current` is the active index; earlier ones are done. */
export function Stepper({ steps, current, complete = false }) {
  return (
    <ol className="stepper" aria-label="Deney adımları">
      {steps.map((step, index) => {
        const done = complete || index < current;
        const state = done ? "done" : index === current ? "current" : "";
        return (
          <li key={step.label} className={`stepper__item ${state}`} aria-current={state === "current" ? "step" : undefined}>
            <span className="stepper__dot">{done ? <Icon name="check" size={18} strokeWidth={3} /> : index + 1}</span>
            {step.label}
          </li>
        );
      })}
    </ol>
  );
}

export function PageHead({ title, text, actions, back }) {
  return (
    <header className="page-head enter">
      <div>
        {back}
        <h1>{title}</h1>
        {text && <p>{text}</p>}
      </div>
      {actions && <div className="page-head__actions">{actions}</div>}
    </header>
  );
}

export function Points({ items }) {
  return (
    <ul className="points">
      {items.filter(Boolean).map((item, index) => (
        <li key={index}><Icon name={item.icon || "chevron-right"} size={16} /><span>{item.text ?? item}</span></li>
      ))}
    </ul>
  );
}

export function Fact({ label, value }) {
  return <div className="fact"><small>{label}</small><strong className="num">{value}</strong></div>;
}
