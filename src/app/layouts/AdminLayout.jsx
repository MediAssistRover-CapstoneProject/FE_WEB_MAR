import AdminSidebar from './AdminSidebar.jsx';
import AdminTopbar from './AdminTopbar.jsx';

export default function AdminLayout({ screen, title, children }) {
  return <div className="app">
    <AdminSidebar active={screen} />
    <main className="workspace">
      <AdminTopbar title={title} />
      <div className="content">{children}</div>
    </main>
  </div>;
}
