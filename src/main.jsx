import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    console.error('DesignMedia UI error:', error, info);
  }
  render() {
    if (this.state.error) {
      return (
        <div className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-[#141414] p-6 text-center text-white">
          <div className="text-[16px] font-semibold">Something went wrong in DesignMedia</div>
          <p className="max-w-md font-mono text-[12px] text-white/60">
            {this.state.error?.message || 'Unexpected rendering error'}
          </p>
          <button
            onClick={() => window.location.reload()}
            className="rounded-lg bg-white px-4 py-2 text-[12px] font-semibold text-[#141414] hover:opacity-90"
          >
            Reload Application
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
