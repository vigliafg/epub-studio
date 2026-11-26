import { store } from '../state/store';
import { TOOLS, GROUPS } from '../tools/registry';
import { Dialog } from './Dialog';

export function AllToolsHub({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Tutti gli strumenti" subtitle="il pannello degli strumenti di EPUB Studio" wide onClose={onClose}>
      <div className="tools-hub">
        {GROUPS.map((group) => {
          const tools = TOOLS.filter((tool) => tool.group === group);
          if (!tools.length) return null;
          return (
            <div className="tools-group" key={group}>
              <h3>{group}</h3>
              <div className="tools-grid">
                {tools.map((tool) => {
                  const Icon = tool.icon;
                  return (
                    <button
                      key={tool.id}
                      className="tool-card"
                      onClick={() => {
                        if (tool.id === 'about' || tool.id === 'shortcuts' || tool.id === 'calibre') {
                          store.set({ toolId: tool.id });
                          return;
                        }
                        store.set({ toolId: tool.id });
                      }}
                    >
                      <span className="icon">
                        <Icon size={16} />
                      </span>
                      <span>
                        <div className="name">{tool.name}</div>
                        <div className="desc">{tool.description}</div>
                        {tool.requiresCalibre && (
                          <div className="desc" style={{ color: 'var(--accent)', marginTop: 3 }}>
                            richiede Calibre
                          </div>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}
