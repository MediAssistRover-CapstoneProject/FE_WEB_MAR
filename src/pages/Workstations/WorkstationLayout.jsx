import AdminNotificationLink from '../../app/layouts/AdminNotificationLink.jsx';
import WorkspaceTabs from '../../shared/ui/WorkspaceTabs.jsx';

const tabs = [
  { id: 'workflow', label: 'Quy trình' },
  { id: 'dispatch', label: 'Điều phối' },
];

export default function WorkstationLayout({ sidebar, screenId, title, onSelectTab, studio = false, children }) {
  return (
    <div className="workflows-screen ws-screen" data-node-id={screenId}>
      {sidebar}
      <main className={studio ? 'workflows-main ws-main ws-main--simulation' : 'workflows-main ws-main'}>
        <header className="workflows-header">
          <div className="ws-header-title">
            <h1>{title}</h1>
            <AdminNotificationLink />
          </div>
          {!studio && <p className="robot-location">MAR-01 · Bệnh viện · tầng 1</p>}
          <WorkspaceTabs label="Không gian quy trình" active="dispatch" onSelect={onSelectTab} items={tabs} />
          <p className="preview-note">
            {studio
              ? 'Chọn robot để quét bản đồ, điều khiển, phát thông báo hoặc dẫn đường tới điểm đã lưu.'
              : 'Quy trình, điểm đích và thông số điều phối được tải từ API.'}
          </p>
        </header>
        {children}
      </main>
    </div>
  );
}
