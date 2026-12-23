import { describe, it, expect } from 'vitest';
import {
  getWikilinkBuildProgress,
  beginWikilinkBuild,
  reportWikilinkBuild,
  endWikilinkBuild,
} from './build-progress';

/**
 * Each test uses a distinct repo name so the module-level (process-local) store
 * never leaks state across cases.
 */
describe('wikilink build-progress store', () => {
  it('returns an idle snapshot for an unknown repo', () => {
    const p = getWikilinkBuildProgress('o', 'unknown-repo', 'main');
    expect(p).toMatchObject({ state: 'idle', done: 0, total: 0 });
  });

  it('beginWikilinkBuild claims a slot and marks it building', () => {
    expect(beginWikilinkBuild('o', 'begin-repo', 'main')).toBe(true);
    expect(getWikilinkBuildProgress('o', 'begin-repo', 'main').state).toBe('building');
  });

  it('beginWikilinkBuild returns false while a build is already in progress (dedupe guard)', () => {
    expect(beginWikilinkBuild('o', 'guard-repo', 'main')).toBe(true);
    expect(beginWikilinkBuild('o', 'guard-repo', 'main')).toBe(false);
  });

  it('reportWikilinkBuild updates done/total while building', () => {
    beginWikilinkBuild('o', 'report-repo', 'main');
    reportWikilinkBuild('o', 'report-repo', 'main', 3, 10);
    expect(getWikilinkBuildProgress('o', 'report-repo', 'main')).toMatchObject({
      state: 'building',
      done: 3,
      total: 10,
    });
  });

  it('reportWikilinkBuild is a no-op once the build has ended', () => {
    beginWikilinkBuild('o', 'ended-repo', 'main');
    reportWikilinkBuild('o', 'ended-repo', 'main', 2, 5);
    endWikilinkBuild('o', 'ended-repo', 'main', 'done');
    reportWikilinkBuild('o', 'ended-repo', 'main', 4, 5); // ignored — not building
    const p = getWikilinkBuildProgress('o', 'ended-repo', 'main');
    expect(p.state).toBe('done');
    expect(p.done).toBe(2); // preserved, not overwritten to 4
  });

  it('endWikilinkBuild preserves counts and lets a fresh build be claimed again', () => {
    beginWikilinkBuild('o', 'restart-repo', 'main');
    reportWikilinkBuild('o', 'restart-repo', 'main', 5, 5);
    endWikilinkBuild('o', 'restart-repo', 'main', 'done');
    expect(getWikilinkBuildProgress('o', 'restart-repo', 'main')).toMatchObject({
      state: 'done',
      done: 5,
      total: 5,
    });
    // A finished build no longer holds the slot.
    expect(beginWikilinkBuild('o', 'restart-repo', 'main')).toBe(true);
    expect(getWikilinkBuildProgress('o', 'restart-repo', 'main')).toMatchObject({
      state: 'building',
      done: 0,
      total: 0,
    });
  });

  it('records an error end state', () => {
    beginWikilinkBuild('o', 'err-repo', 'main');
    reportWikilinkBuild('o', 'err-repo', 'main', 1, 4);
    endWikilinkBuild('o', 'err-repo', 'main', 'error');
    expect(getWikilinkBuildProgress('o', 'err-repo', 'main').state).toBe('error');
  });

  it('isolates progress per repo+ref key', () => {
    beginWikilinkBuild('o', 'iso-repo', 'main');
    reportWikilinkBuild('o', 'iso-repo', 'main', 1, 2);
    // Different ref → independent entry, still idle.
    expect(getWikilinkBuildProgress('o', 'iso-repo', 'dev').state).toBe('idle');
  });
});
