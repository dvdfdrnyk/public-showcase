import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';
import mongoose from 'mongoose';
import { addProjectContributor } from '@/lib/contributors';
import { NextResponse } from 'next/server';
import { COUNT, TEXT, hasForbiddenCharacters, tooManyMessage } from '@/lib/limits';

const MAX_EXTRA_HEADINGS = 2_000;

type Claim = { heading: string; account_ids: string[] };

// PATCH — claim or unclaim a body section for the current user
export const PATCH = withAuth(async (req, context, user) => {
  const { id } = await context.params;
  if (!mongoose.isObjectIdOrHexString(id)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  await connectDB();

  const body = (await req.json().catch(() => null)) as { heading?: unknown; action?: unknown; extra_headings?: unknown } | null;
  const heading = body?.heading;
  const action = body?.action;
  const rawExtra = body?.extra_headings;
  // A heading (or task id) is one line of at most TEXT.sectionHeading
  // characters. Unclaiming a task sends every descendant id (its subtasks,
  // child groups and their subtasks), so the cap leaves room for a large task
  // rather than refusing the whole unclaim.
  const isHeading = (h: unknown): h is string =>
    typeof h === 'string' && h.length > 0 && h.length <= TEXT.sectionHeading && !hasForbiddenCharacters(h);
  if (
    rawExtra !== undefined &&
    (!Array.isArray(rawExtra) || rawExtra.length > MAX_EXTRA_HEADINGS || !rawExtra.every(isHeading))
  ) {
    return NextResponse.json({ error: `extra_headings must be up to ${MAX_EXTRA_HEADINGS} headings` }, { status: 400 });
  }
  const extra_headings = rawExtra as string[] | undefined;
  if (!isHeading(heading) || (action !== 'claim' && action !== 'unclaim' && action !== 'claim-single')) {
    return NextResponse.json({ error: 'heading and action (claim|unclaim|claim-single) required' }, { status: 400 });
  }

  const project = await Project.findById(id);
  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const accountId = user._id.toString();
  // Entries nobody claims any more are dropped, so the list holds only live claims.
  const claims: Claim[] = ((project.section_claims ?? []) as Claim[]).filter((c) => c.account_ids.length > 0);
  const existing = claims.find((c) => c.heading === heading);

  if ((action === 'claim' || action === 'claim-single') && !existing && claims.length >= COUNT.sectionClaims) {
    return NextResponse.json(
      { error: tooManyMessage('A project', COUNT.sectionClaims, 'claims') },
      { status: 400 },
    );
  }

  if (action === 'claim') {
    if (existing) {
      if (!existing.account_ids.includes(accountId)) {
        existing.account_ids.push(accountId);
      }
    } else {
      claims.push({ heading, account_ids: [accountId] });
    }
  } else if (action === 'claim-single') {
    // Replace any existing claimers — only one user allowed
    if (existing) {
      existing.account_ids = [accountId];
    } else {
      claims.push({ heading, account_ids: [accountId] });
    }
  } else {
    // unclaim: remove from this heading plus any cascaded extra_headings
    const allToUnclaim = new Set([heading, ...(extra_headings ?? [])]);
    for (const entry of claims) {
      if (allToUnclaim.has(entry.heading)) {
        entry.account_ids = entry.account_ids.filter((a: string) => a !== accountId);
      }
    }
  }

  project.section_claims = claims.filter((c) => c.account_ids.length > 0);
  // Only the claims changed: a value another field held before the schema had
  // its limits must never block a claim.
  await project.save({ validateModifiedOnly: true });

  if (action === 'claim' || action === 'claim-single') {
    await addProjectContributor(id, accountId);
  }

  return NextResponse.json({ section_claims: project.section_claims });
});
