import { PlayerProvider, usePlayer } from './player';
import { ClosePrompt } from './shell/ClosePrompt';
import { useAppLayout } from './platform';
import { PureRoot } from './pure/context';
import { DesktopShell } from './shell/DesktopShell';
import { LibraryProvider } from './shell/library';
import { MobileShell } from './shell/MobileShell';
import { usePlaybackAura } from './audio/usePlaybackAura';
import { PersonalProvider } from './personal/themeStore';
import { UiConfigProvider } from './personal/uiConfigStore';
import { CoverAlchemySync } from './personal/CoverAlchemyCard';
import { UiCustomizer } from './personal/UiCustomizer';
import { FreeDragProvider } from './components/FreeDraggable';
import './personal/personal.css';
import './personal/ui-customizer.css';
import './theme-zones.css';
import './native-clean.css';
import './pure/pure-cinema.css';

function ShellSwitch() {
  const layout = useAppLayout();
  usePlaybackAura();
  usePlayer();
  return layout === 'mobile' ? <MobileShell /> : <DesktopShell />;
}

export function App() {
  return (
    <PersonalProvider>
      <UiConfigProvider>
        <PlayerProvider>
          <LibraryProvider>
            <FreeDragProvider>
              <PureRoot>
                <ShellSwitch />
                <ClosePrompt />
                <UiCustomizer />
                <CoverAlchemySync />
              </PureRoot>
            </FreeDragProvider>
          </LibraryProvider>
        </PlayerProvider>
      </UiConfigProvider>
    </PersonalProvider>
  );
}
