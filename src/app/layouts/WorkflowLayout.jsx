import AdminSidebar from './AdminSidebar.jsx';

export default function WorkflowLayout({ page: Page }) {
  return <Page sidebar={<AdminSidebar active="Workflows" />} />;
}
