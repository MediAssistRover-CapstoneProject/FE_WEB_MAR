import { vi } from '../../../shared/i18n/vi.js';
import AuthRobotShowcase from './AuthRobotShowcase.jsx';
import BrandMark from '../../../shared/ui/BrandMark.jsx';
import '../auth.css';

export default function AuthShell({ children }) {
  return <div className="auth-flow">
    <div className="auth-bg-grid" aria-hidden="true" />
    <div className="auth-bg-orb auth-bg-orb--1" aria-hidden="true" />
    <div className="auth-bg-orb auth-bg-orb--2" aria-hidden="true" />

    <header>
      <strong className="auth-logo">
        <span className="auth-logo-mark"><BrandMark /></span>
        <span className="auth-logo-text">
          <span>MediAssist<em>Rover</em></span>
          <small>{vi('HOSPITAL SERVICE ROBOTICS')}</small>
        </span>
      </strong>
      <span>{vi('Care operations, made simple')}</span>
    </header>

    <div className="auth-main">
      <section className="auth-brand">
        <span className="auth-brand-badge"><i>LIVE</i>Robot dịch vụ bệnh viện</span>
        <h1>{vi('A calmer floor.')}<br /><em>{vi('A happier team.')}</em></h1>
        <p>{vi('Every delivery, request and handoff stays right where your team needs it.')}</p>
        <AuthRobotShowcase />
        <div className="auth-brand-note">
          <i>✓</i>
          <span>
            <strong>{vi('Everything is in motion')}</strong>
            <small>{vi('Your workspace is ready when you are.')}</small>
          </span>
        </div>
      </section>

      {vi(children)}
    </div>

    <footer>
      <span>{vi('© 2026 MediAssistRover')}</span>
      <span>{vi('Private & secure workspace')}</span>
    </footer>
  </div>;
}
