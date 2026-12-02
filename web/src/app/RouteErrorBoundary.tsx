import { Component, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useT } from '@/shared/i18n';
import { AppHeader, EmptyState, PrimaryButton, Screen } from '@/shared/ui';

class Boundary extends Component<{ children: ReactNode; fallback: ReactNode; path: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidUpdate(previous: Readonly<typeof this.props>) {
    if (this.state.failed && this.props.path !== previous.path) this.setState({ failed: false });
  }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const t = useT();
  return <Boundary path={location.pathname} fallback={
    <Screen header={<AppHeader title="SruNal" onBack={() => navigate('/apps', { replace: true })} />}>
      <EmptyState icon="error" title={t('screenLoadFailed')} text={t('screenLoadFailedHint')}
        action={<PrimaryButton onClick={() => window.location.reload()}>{t('refresh')}</PrimaryButton>} />
    </Screen>
  }>{children}</Boundary>;
}
