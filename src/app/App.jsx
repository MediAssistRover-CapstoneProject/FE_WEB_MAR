import AppRoutes from './router/AppRoutes.jsx';
import ToastViewport from '../shared/notifications/ToastViewport.jsx';

export default function App() {
  return <>
    <AppRoutes />
    <ToastViewport />
  </>;
}
