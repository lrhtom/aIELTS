import { useState, useRef, useEffect } from 'react';
import { apiClient } from '../../../api';
import type { WorkshopProject } from '../../../site/types';
import { runWorkshopGenerateWorkflow } from '../../../site/workflows';
import SandboxPreview from '../../../components/site/SandboxPreview';
import { useSignals } from '@preact/signals-react/runtime';

export default function WorkshopRevision({ project, zh }: { project: WorkshopProject; zh: boolean }) {
  useSignals();
  const [request, setRequest] = useState('');
  const [message, setMessage] = useState('');
  const [proposal, setProposal] = useState<{ base: string; html: string }>();
  const [busy, setBusy] = useState(false);
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  async function preview() {
    if (job.current || !request.trim()) return;
    const controller = new AbortController();
    job.current = controller;
    const base = project.html;
    setBusy(true);
    setMessage('');
    setProposal(undefined);
    try {
      const result = await runWorkshopGenerateWorkflow(
        project.title,
        request,
        apiClient.getCsrfToken(),
        controller.signal,
        undefined,
        base,
      );
      if (controller.signal.aborted) return;
      if (!result.ok || !result.data) throw new Error();
      setProposal({ base, html: result.data.html });
    } catch {
      if (!controller.signal.aborted)
        setMessage(zh ? '修改未生成，原稿已保留。' : 'Revision unavailable. Original preserved.');
    } finally {
      job.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const changed = proposal && project.html !== proposal.base;
  return (
    <>
      <label>
        {zh ? '用自然语言修改当前页面' : 'Revise this page'}
        <textarea
          className="inp"
          maxLength={1500}
          value={request}
          disabled={busy}
          onChange={(e) => setRequest(e.target.value)}
        />
      </label>
      <button
        className="site-btn"
        disabled={busy || !request.trim() || !project.title.trim()}
        onClick={preview}
      >
        {busy ? '…' : zh ? '生成修改预览' : 'Preview revision'}
      </button>
      {message && <span role="alert">{message}</span>}
      {proposal && (
        <>
          <SandboxPreview title={zh ? '修改预览' : 'Revision preview'} html={proposal.html} />
          {changed && (
            <span role="alert">
              {zh ? '原稿已变更，请重新生成' : 'Source changed. Regenerate before applying.'}
            </span>
          )}
          <div className="site-row">
            <button
              className="site-btn primary"
              disabled={!!changed}
              onClick={() => {
                if (project.html !== proposal.base) return;
                project.html = proposal.html;
                project.updatedAt = Date.now();
                project.source = 'workflow';
                setProposal(undefined);
                setRequest('');
              }}
            >
              {zh ? '应用修改' : 'Apply revision'}
            </button>
            <button className="site-btn" onClick={() => setProposal(undefined)}>
              {zh ? '放弃' : 'Discard'}
            </button>
          </div>
        </>
      )}
    </>
  );
}
