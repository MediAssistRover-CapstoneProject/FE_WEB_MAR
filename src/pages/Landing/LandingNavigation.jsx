import { vi } from '../../shared/i18n/vi.js';
import BrandMark from '../../shared/ui/BrandMark.jsx';

const scrollTo = id => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });

function Logo() {
  return <span className="lp-logo" role="img" aria-label="MediAssistRover">
    <span className="lp-logo-mark"><BrandMark /></span>
    <span className="lp-logo-text"><b>MediAssist<span>Rover</span></b><small>{vi('HOSPITAL SERVICE ROBOTICS')}</small></span>
  </span>;
}

export function LandingHeader({ onLogin, onRegister }) {
  return <header className="lp-header">
    <Logo />
    <nav className="lp-nav" aria-label={vi('Primary navigation')}>
      <button id="nav-features" className="lp-nav-link" onClick={() => scrollTo('features')}>{vi('Features')}</button>
      <button id="nav-robot" className="lp-nav-link" onClick={() => scrollTo('robot')}>Giới thiệu</button>
      <button id="nav-how" className="lp-nav-link" onClick={() => scrollTo('how-it-works')}>{vi('How it works')}</button>
      <button id="nav-login" type="button" className="lp-btn lp-btn--ghost" onClick={onLogin}>{vi('Log in')}</button>
      <button id="nav-register" type="button" className="lp-btn lp-btn--primary" onClick={onRegister}>Yêu cầu tài khoản</button>
    </nav>
  </header>;
}

export function LandingFooter({ onLogin, onRegister }) {
  return <footer className="lp-footer">
    <div className="lp-footer-main">
      <div className="lp-footer-brand">
        <Logo />
        <p>{vi('A calmer, more connected way to care.')}</p>
        <button className="lp-footer-login" onClick={onLogin}>{vi('Log in to your workspace →')}</button>
      </div>
      <div className="lp-footer-links">
        <div><b>{vi('Explore')}</b><button onClick={() => scrollTo('features')}>{vi('What we do')}</button><button onClick={() => scrollTo('robot')}>Về MediAssistRover</button><button onClick={() => scrollTo('how-it-works')}>{vi('How it works')}</button></div>
        <div><b>{vi('Workspace')}</b><button onClick={onLogin}>{vi('Log in')}</button><button onClick={onRegister}>Yêu cầu tài khoản</button></div>
        <div><b>{vi('Built for care teams')}</b><span>{vi('Purposeful robotics.')}<br />{vi('Human-centered care.')}</span></div>
      </div>
    </div>
    <div className="lp-footer-bottom"><span>{vi('© 2026 MediAssistRover. All rights reserved.')}</span><span>{vi('Private & secure hospital workspace')}</span></div>
  </footer>;
}

export function LandingAccountActions({ idPrefix, loginLabel, onLogin, onRegister }) {
  return <div className="lp-actions">
    <button id={`${idPrefix}-register`} type="button" className="lp-btn lp-btn--primary" onClick={onRegister}>
      Yêu cầu tài khoản <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
    </button>
    <button id={`${idPrefix}-login`} type="button" className="lp-btn lp-btn--ghost" onClick={onLogin}>{vi(loginLabel)}</button>
  </div>;
}
