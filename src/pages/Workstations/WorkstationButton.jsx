import { vi } from '../../shared/i18n/vi.js';
import './workstationLayout.css';

export function MarButton({ children, variant = 'primary', className = '', onClick, disabled = false }) {
  return <button className={`wf-button ${variant} ${className}`} type="button" onClick={onClick} disabled={disabled}>{vi(children)}</button>;
}
