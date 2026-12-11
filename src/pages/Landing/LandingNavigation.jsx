import BrandMark from '../../shared/ui/BrandMark.jsx';

const scrollTo = id => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });

function Logo() {
  return <span className="lp-logo" role="img" aria-label="MediAssistRover">
    <span className="lp-logo-mark"><BrandMark /></span>
    <span className="lp-logo-text"><b>MediAssist<span>Rover</span></b><small>Robot dịch vụ bệnh viện</small></span>
  </span>;
}

export function LandingHeader({ onLogin, onRegister }) {
  return <header className="lp-header">
    <Logo />
    <nav className="lp-nav" aria-label={'Điều hướng chính'}>
      <button id="nav-features" className="lp-nav-link" onClick={() => scrollTo('features')}>Tính năng</button>
      <button id="nav-robot" className="lp-nav-link" onClick={() => scrollTo('robot')}>Giới thiệu</button>
      <button id="nav-how" className="lp-nav-link" onClick={() => scrollTo('how-it-works')}>Cách hoạt động</button>
      <button id="nav-login" type="button" className="lp-btn lp-btn--ghost" onClick={onLogin}>Đăng nhập</button>
      <button id="nav-register" type="button" className="lp-btn lp-btn--primary" onClick={onRegister}>Yêu cầu tài khoản</button>
    </nav>
  </header>;
}

export function LandingFooter({ onLogin, onRegister }) {
  return <footer className="lp-footer">
    <div className="lp-footer-main">
      <div className="lp-footer-brand">
        <Logo />
        <p>Chăm sóc nhẹ nhàng hơn, kết nối tốt hơn.</p>
        <button className="lp-footer-login" onClick={onLogin}>Đăng nhập không gian làm việc →</button>
      </div>
      <div className="lp-footer-links">
        <div><b>Khám phá</b><button onClick={() => scrollTo('features')}>Chúng tôi làm gì</button><button onClick={() => scrollTo('robot')}>Về MediAssistRover</button><button onClick={() => scrollTo('how-it-works')}>Cách hoạt động</button></div>
        <div><b>Không gian làm việc</b><button onClick={onLogin}>Đăng nhập</button><button onClick={onRegister}>Yêu cầu tài khoản</button></div>
        <div><b>Dành cho đội ngũ chăm sóc</b><span>Robot phục vụ thiết thực.<br />Chăm sóc lấy con người làm trọng tâm.</span></div>
      </div>
    </div>
    <div className="lp-footer-bottom"><span>© 2026 MediAssistRover. Bảo lưu mọi quyền.</span><span>{'Không gian bệnh viện riêng tư & bảo mật'}</span></div>
  </footer>;
}

export function LandingAccountActions({ idPrefix, loginLabel, onLogin, onRegister }) {
  return <div className="lp-actions">
    <button id={`${idPrefix}-register`} type="button" className="lp-btn lp-btn--primary" onClick={onRegister}>
      Yêu cầu tài khoản <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
    </button>
    <button id={`${idPrefix}-login`} type="button" className="lp-btn lp-btn--ghost" onClick={onLogin}>{loginLabel}</button>
  </div>;
}
