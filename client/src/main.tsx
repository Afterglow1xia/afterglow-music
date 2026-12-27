import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { AdminApp } from './admin/AdminApp';
import { App } from './App';
import './styles.css';
import './motion.css';

interface BoundaryState {
  error: string | null;
}

class ErrorBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error: error.message || '界面出现问题' };
  }

  render() {
    if (this.state.error) {
      return (
        <main className="fatal">
          <h1>Afterglow</h1>
          <p>界面遇到问题，请刷新页面。如果刚刚启动，请确认命令行窗口还开着。</p>
          <p>{this.state.error}</p>
          <button type="button" className="primary-button" onClick={() => location.reload()}>
            刷新
          </button>
        </main>
      );
    }
    return this.props.children;
  }
}

const root = document.getElementById('root');
if (!root) throw new Error('找不到页面根节点');

if (window.feimaoDesktop) document.documentElement.classList.add('desktop-glass');

const admin = location.pathname === '/admin' || location.pathname.startsWith('/admin/');

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      {admin ? <AdminApp /> : <App />}
    </ErrorBoundary>
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
