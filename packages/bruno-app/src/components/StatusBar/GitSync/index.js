import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { IconGitBranch } from '@tabler/icons';
import Modal from 'components/Modal';
import Portal from 'components/Portal';

const invoke = (channel, ...args) => window.ipcRenderer.invoke(channel, ...args);

const GitSync = ({ workspacePath }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [status, setStatus] = useState(null);
  const [message, setMessage] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    invoke('renderer:git-sync-status', workspacePath)
      .then(setStatus)
      .catch((error) => setResult({ error: error.message }));
  }, [workspacePath]);

  useEffect(() => {
    if (!isOpen) return;
    setStatus(null);
    setResult(null);
    refresh();
  }, [isOpen, refresh]);

  const sync = async (allowSecrets = false) => {
    if (busy) return;
    setBusy(true);
    setResult(null);
    try {
      const response = await invoke('renderer:git-sync', workspacePath, { message, allowSecrets });
      setResult(response);
      if (response.ok) {
        setMessage('');
        toast.success(response.committed ? 'Committed and synced' : 'Synced');
      }
    } catch (error) {
      setResult({ error: error.message });
    }
    setBusy(false);
    refresh();
  };

  const files = status?.files || [];

  return (
    <>
      <button
        className="status-bar-button"
        data-trigger="git-sync"
        onClick={() => setIsOpen(true)}
        tabIndex={0}
        aria-label="Git commit and sync"
      >
        <div className="console-button-content">
          <IconGitBranch size={16} strokeWidth={1.5} aria-hidden="true" />
          <span className="console-label">Git</span>
        </div>
      </button>

      {isOpen && (
        <Portal>
          <Modal
            size="md"
            title="Commit & Sync"
            confirmText={busy ? 'Syncing...' : 'Commit & Sync'}
            confirmDisabled={busy || !status?.root}
            handleConfirm={() => sync(false)}
            handleCancel={() => setIsOpen(false)}
            cancelText="Close"
          >
            {!status && <div>Reading repository...</div>}

            {status && !status.root && <div>This workspace is not inside a Git repository.</div>}

            {status?.root && (
              <>
                <div className="mb-1">{status.root}</div>
                <div className="mb-3 text-muted">
                  {status.branch}
                  {status.tracking ? ` → ${status.tracking}` : ' (no upstream)'}
                  {` · ${status.ahead} to push · ${status.behind} to pull`}
                </div>

                <div className="mb-1">{files.length ? `${files.length} changed` : 'No local changes'}</div>
                {files.length > 0 && (
                  <div className="mb-3 overflow-auto" style={{ maxHeight: '12rem' }}>
                    {files.slice(0, 200).map((file) => (
                      <div key={file.path} className="text-xs whitespace-nowrap">
                        <span className="text-muted">{file.state}</span> {file.path}
                      </div>
                    ))}
                    {files.length > 200 && <div className="text-xs text-muted">and {files.length - 200} more</div>}
                  </div>
                )}

                <input
                  type="text"
                  className="textbox w-full"
                  placeholder="Commit message (optional)"
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  autoFocus
                />
                <div className="mt-1 text-xs text-muted">Unsaved requests are not included.</div>
              </>
            )}

            {result?.error && (
              <div className="mt-3">
                <div className="text-red-500">{result.error}</div>
                {result.secretFiles && (
                  <>
                    {result.secretFiles.map((file) => (
                      <div key={file} className="text-xs">{file}</div>
                    ))}
                    <button type="button" className="mt-2 text-link" disabled={busy} onClick={() => sync(true)}>
                      Commit anyway
                    </button>
                  </>
                )}
              </div>
            )}
          </Modal>
        </Portal>
      )}
    </>
  );
};

export default GitSync;
