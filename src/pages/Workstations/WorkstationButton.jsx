import './workstationLayout.css';

export function MarButton({ children, variant = 'primary', className = '', onClick, disabled = false }) {
  return <button className={`wf-button ${variant} ${className}`} type="button" onClick={onClick} disabled={disabled}>{children}</button>;
}
