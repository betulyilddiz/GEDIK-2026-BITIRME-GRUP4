import Icon from "../ui/Icon";

/** A box in a process diagram. Clickable when `onOpen` is given. */
export function FlowNode({ icon, title, text, value, tone, onOpen, step, children, className = "", delay = 0 }) {
  const Tag = onOpen ? "button" : "div";
  return (
    <Tag type={onOpen ? "button" : undefined} className={`flow-node enter ${tone ? "tone-" + tone : ""} ${className}`}
      onClick={onOpen} style={{ "--delay": `calc(${delay} * var(--stagger))` }}>
      <span className="flow-node__top">
        {step && <span className="flow-node__step">{step}</span>}
        {icon && <span className="flow-node__icon"><Icon name={icon} size={22} /></span>}
        {tone && <span className={`flow-node__state tone-${tone}`} aria-hidden="true"><Icon name={tone === "good" ? "check" : tone === "bad" ? "x" : "minus"} size={12} strokeWidth={3} /></span>}
      </span>
      <strong className="flow-node__title">{title}</strong>
      {value != null && <span className="flow-node__value num">{value}</span>}
      {text && <span className="flow-node__text">{text}</span>}
      {children}
      {onOpen && <span className="flow-node__more" aria-hidden="true"><Icon name="chevron-right" size={13} /></span>}
    </Tag>
  );
}

/** Connector with dots that flow while data is moving; still and grey when the link is down. */
export function FlowArrow({ live = true, label }) {
  return (
    <div className={"flow-arrow" + (live ? " is-live" : " is-down")} aria-hidden={label ? undefined : true}>
      <span className="flow-arrow__line" />
      <span className="flow-arrow__head" />
      {label && <small>{label}</small>}
    </div>
  );
}
