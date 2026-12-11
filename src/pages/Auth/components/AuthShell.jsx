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
          <small>Robot dịch vụ bệnh viện</small>
        </span>
      </strong>
      <span>Vận hành chăm sóc, đơn giản hơn</span>
    </header>

    <div className="auth-main">
      <section className="auth-brand">
        <span className="auth-brand-badge"><i>LIVE</i>Robot dịch vụ bệnh viện</span>
        <h1>Không gian bình yên hơn.<br /><em>Đội ngũ hạnh phúc hơn.</em></h1>
        <p>Mọi lượt giao nhận, yêu cầu và bàn giao luôn trong tầm quản lý của đội ngũ.</p>
        <AuthRobotShowcase />
        <div className="auth-brand-note">
          <i>✓</i>
          <span>
            <strong>Mọi hoạt động đều thông suốt</strong>
            <small>Không gian làm việc luôn sẵn sàng cùng bạn.</small>
          </span>
        </div>
      </section>

      {children}
    </div>

    <footer>
      <span>© 2026 MediAssistRover</span>
      <span>{'Không gian làm việc riêng tư & bảo mật'}</span>
    </footer>
  </div>;
}
