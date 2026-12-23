'use client';

import { useState } from 'react';
import Overlay from '@/components/ui/Overlay';
import { DEMO_REPO_TEXT, DemoRepoChoices, useDemoCatalog, type DemoCatalogRepo } from './DemoRepoCatalog';
import { showDemoToast } from './demo-client';
import { demoGitHubFeatureMessage, isDemoRefusal } from '@/lib/demo';

/**
 * The demo copy's way to link a curated repo to a project, and to unlink it
 * (spec R2-1; the Migrate wizard is not offered in the demo). Both are saves
 * in the code's copy: the project's github_repos changes, nothing reaches GitHub.
 */

export function DemoLinkRepo({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const repos = useDemoCatalog(open);

  async function link(repo: DemoCatalogRepo) {
    setBusy(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/github/link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Only the catalog id: the server takes the repo from its own catalog.
        body: JSON.stringify({ catalog_id: repo.id }),
      });
      // The project page keeps the project in client state: reload it, as the Migrate wizard does.
      if (res.ok) window.location.reload();
      else if (!isDemoRefusal(res)) showDemoToast(DEMO_REPO_TEXT.linkFailed);
    } catch {
      showDemoToast(DEMO_REPO_TEXT.linkFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="text-xs underline hover:opacity-80 cursor-pointer" style={{ color: '#EFECE7', background: 'none', border: 'none', padding: 0 }}>
        {DEMO_REPO_TEXT.linkButton}
      </button>
      {/* A dialog on the page itself (the shared overlay, portaled to body),
          so the project header cannot clip it; the full backdrop, as for every
          dialog with buttons. */}
      <Overlay
        open={open}
        onClose={() => setOpen(false)}
        ariaLabel={DEMO_REPO_TEXT.linkHeading}
        className="w-[min(92vw,30rem)] max-h-[80vh] shadow-2xl"
        style={{ background: '#232323', border: '1px solid #383838' }}
        bodyClassName="p-4 space-y-3"
      >
        <p className="text-xs uppercase tracking-widest" style={{ color: '#A39C8F' }}>
          {DEMO_REPO_TEXT.linkHeading}
        </p>
        {repos && <DemoRepoChoices repos={repos} onChoose={(r) => void link(r)} disabled={busy} />}
        <button type="button" onClick={() => setOpen(false)} className="text-xs uppercase tracking-widest cursor-pointer" style={{ color: '#A39C8F', background: 'none', border: 'none', padding: 0 }}>
          {DEMO_REPO_TEXT.cancel}
        </button>
      </Overlay>
    </>
  );
}

export function DemoUnlinkRepo({ projectId }: { projectId: string }) {
  const [busy, setBusy] = useState(false);
  async function unlink() {
    setBusy(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/github/unlink`, { method: 'POST' });
      if (res.ok) window.location.reload();
      else if (!isDemoRefusal(res)) showDemoToast(DEMO_REPO_TEXT.unlinkFailed);
    } catch {
      showDemoToast(DEMO_REPO_TEXT.unlinkFailed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <button type="button" onClick={() => void unlink()} disabled={busy} className="text-xs underline hover:opacity-80 cursor-pointer" style={{ color: '#A39C8F', background: 'none', border: 'none', padding: 0 }}>
      {DEMO_REPO_TEXT.unlinkButton}
    </button>
  );
}

/**
 * A demo project's Repo, Inbox or Timeline tab with no repo linked: the
 * approved "{Feature} needs GitHub…" line, and where to go next.
 */
export function DemoNoRepo({ feature }: { feature: string }) {
  return (
    <>
      {demoGitHubFeatureMessage(feature)}
      <span className="block mt-2">{DEMO_REPO_TEXT.linkHint}</span>
    </>
  );
}
