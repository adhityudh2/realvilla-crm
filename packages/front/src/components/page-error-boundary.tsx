import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useI18n } from '../i18n';
import { Button } from './ui/button';

function Fallback({ error }: { error: Error }) {
  const { tx } = useI18n();
  return (
    <div className="page">
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
        <h1 className="text-xl">{tx('This page could not be shown', 'No se ha podido mostrar esta página')}</h1>
        <p className="text-sm text-muted-foreground">
          {tx('Nothing was lost. Reload the page, or go back and try again.', 'No se ha perdido nada. Recarga la página, o vuelve atrás e inténtalo de nuevo.')}
        </p>
        <div className="flex gap-2">
          <Button onClick={() => window.location.reload()}>{tx('Reload', 'Recargar')}</Button>
          <Button variant="outline" onClick={() => window.history.back()}>{tx('Go back', 'Volver')}</Button>
        </div>
        <code className="mt-2 max-w-full truncate text-xs text-muted-foreground">{error.message}</code>
      </div>
    </div>
  );
}

class Boundary extends Component<{ children: ReactNode; resetKey: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }
  render() {
    return this.state.error ? <Fallback error={this.state.error} /> : this.props.children;
  }
}

/** Keeps the menu and the rest of the app working when one page fails; moving to another page clears it. */
export function PageErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <Boundary resetKey={pathname}>{children}</Boundary>;
}
