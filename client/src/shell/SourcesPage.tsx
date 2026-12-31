import { useEffect, useState } from 'react';
import { CustomSources } from '../components/CustomSources';
import { PlatformSyncCard } from '../components/PlatformSyncCard';
import { SourceHelpButton, SourceHelpModal } from '../components/SourceHelp';
import { useLibrary } from './library';

export function SourcesPage({ startOn, forceHelp }: { startOn: 'list' | 'edit'; forceHelp?: boolean }) {
  const library = useLibrary();
  const [tab, setTab] = useState<'list' | 'edit'>(startOn);
  const [help, setHelp] = useState(Boolean(forceHelp));
  useEffect(() => { setTab(startOn); }, [startOn]);
  useEffect(() => { if (forceHelp) setHelp(true); }, [forceHelp]);

  const added = library.sources.filter((source) => source.id !== 'local');

  return (
    <div className="sources-page">
      {tab === 'edit' && (
        <p className="breadcrumb">
          <button type="button" onClick={() => setTab('list')}>音源</button>
          <span> / 添加音源</span>
        </p>
      )}
      {tab === 'list' ? (
        <>
          <header className="sources-title-row">
            <div>
              <h1>音源接入</h1>
            </div>
            <SourceHelpButton onClick={() => setHelp(true)} />
          </header>
          <PlatformSyncCard />
          <div className="sources-list">
            <div className="sources-subtitle-row">
              <h2 className="sources-subtitle">已添加的音源</h2>
            </div>
            {added.length === 0 && library.sources.length === 0 && <p className="sources-empty">还没有保存过自定义音源。</p>}
            <ul>
              {library.sources.map((source) => (
                <li key={source.id}>
                  <div className="source-row-meta">
                    <strong>{source.id === 'local' ? '本地曲库' : source.name}</strong>
                    {source.id === 'local' && <span className="source-builtin">内置</span>}
                    <span className={source.enabled ? 'source-status-pill on' : 'source-status-pill'}>
                      {source.enabled ? '已启用' : '已关闭'}
                    </span>
                  </div>
                  <button type="button" className="ghost-button" onClick={() => void library.toggleSource(source.id, !source.enabled)}>
                    {source.enabled ? '关闭' : '开启'}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : (
        <>
          <header className="sources-title-row">
            <div>
              <h1>音源接入</h1>
            </div>
            <SourceHelpButton onClick={() => setHelp(true)} />
          </header>
          <CustomSources
            onChanged={() => void library.reloadSources().catch(() => undefined)}
            onHelp={() => setHelp(true)}
          />
        </>
      )}
      {help && <SourceHelpModal onClose={() => setHelp(false)} />}
    </div>
  );
}
