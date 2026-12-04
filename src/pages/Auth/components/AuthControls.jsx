import { useState } from 'react';
import { vi } from '../../../shared/i18n/vi.js';

export function AuthButton({ secondary, children, onClick, disabled = false, type = 'button' }) {
  return <button type={type} disabled={disabled} className={secondary ? 'auth-button auth-button--secondary' : 'auth-button'} onClick={onClick}>{vi(children)}</button>;
}

export function AuthField({ label, type = 'text', placeholder, value, onChange }) {
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === 'password';
  const inputType = isPassword && revealed ? 'text' : type;

  return <label className="auth-field">
    <span>{vi(label)}</span>
    <span className="auth-input-wrap">
      <input
        className={isPassword ? 'has-toggle' : undefined}
        aria-label={vi(label)}
        type={inputType}
        placeholder={vi(placeholder)}
        value={value}
        onChange={(event) => onChange?.(event.target.value)}
      />
      {isPassword && (
        <button
          type="button"
          className="auth-eye"
          tabIndex={-1}
          aria-label={revealed ? 'Ẩn ký tự' : 'Hiện ký tự'}
          onClick={() => setRevealed(r => !r)}
        >
          {revealed ? (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.8 21.8 0 0 1 5.06-6.94" />
              <path d="M1 1l22 22" />
              <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-3.17 4.49" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          )}
        </button>
      )}
    </span>
  </label>;
}
