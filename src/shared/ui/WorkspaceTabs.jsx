import './workspaceTabs.css';

export default function WorkspaceTabs({items, active, onSelect, label}) {
  return <nav className="workspace-tabs" aria-label={label}>{items.map(item =>
    <button key={item.id} type="button" disabled={item.disabled} title={item.hint}
      aria-current={active === item.id ? 'page' : undefined} onClick={() => onSelect(item.id)}>{item.label}</button>
  )}</nav>;
}
