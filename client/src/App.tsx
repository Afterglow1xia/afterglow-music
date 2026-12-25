import { PlayerProvider } from './player';
import { ClosePrompt } from './shell/ClosePrompt';
import { useAppLayout } from './platform';
import { PureRoot } from './pure/context';
import { DesktopShell } from './shell/DesktopShell';
import { LibraryProvider } from './shell/library';
import { MobileShell } from './shell/MobileShell';

function ShellSwitch() {
  const layout = useAppLayout();
  return layout === 'mobile' ? <MobileShell /> : <DesktopShell />;
}

export function App() {
  return (
    <PlayerProvider>
      <LibraryProvider>
        <PureRoot>
          <ShellSwitch />
          <ClosePrompt />
        </PureRoot>
      </LibraryProvider>
    </PlayerProvider>
  );
}
