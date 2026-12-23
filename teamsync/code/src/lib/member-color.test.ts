/**
 * Row 2c (v2.0.10), acceptance hook 5: a new member, who joins only through
 * GitHub (findOrClaimV1Account), gets a random tag color at hsl(h 65% 58%),
 * at least TAG_HUE_MIN_GAP degrees from the team's hues, stored as hex. A
 * returning member keeps theirs, and no existing color changes (Q3). Real
 * database.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { hexToHsl } from './color';
import { TAG_HUE_MIN_GAP, hueDistance, randomTagColor, tagHue } from './tag-colors';

let mongod: MongoMemoryServer;
let Account: typeof import('@/models/Account').default;
let findOrClaimV1Account: typeof import('./github-app').findOrClaimV1Account;
let pickNewMemberColor: typeof import('./member-color').pickNewMemberColor;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  ({ findOrClaimV1Account } = await import('./github-app'));
  ({ pickNewMemberColor } = await import('./member-color'));
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

beforeEach(async () => {
  await Account.deleteMany({});
});

const signUp = (github_id: number, github_login: string) =>
  findOrClaimV1Account({
    github_id,
    github_login,
    email: `${github_login}@example.com`,
    avatar_url: null,
    access_token_enc: 'enc-access',
    refresh_token_enc: 'enc-refresh',
  });

let n = 0;
async function member(tag_color: string, extra: Record<string, unknown> = {}) {
  n += 1;
  return Account.create({ name: `Member ${n}`, email: `m${n}@example.com`, status: 'active', tag_color, ...extra });
}

function minDistance(color: string, team: string[]): number {
  const hue = hexToHsl(color)!.h;
  return Math.min(...team.map(tagHue).filter((h): h is number => h !== null).map((h) => hueDistance(hue, h)));
}

/** The widest gap between the team's neighboring hues, in degrees. */
function widestGap(team: string[]): number {
  const hues = team.map(tagHue).filter((h): h is number => h !== null).sort((a, b) => a - b);
  return Math.max(...hues.map((h, i) => (i + 1 < hues.length ? hues[i + 1] : hues[0] + 360) - h));
}

describe('a new member\'s tag color (row 2c)', () => {
  it('keeps 30° from the demo-sized team on every draw', async () => {
    const team = ['#10B981', '#3B82F6', '#F59E0B', '#8B5CF6', '#EC4899'];
    for (const color of team) await member(color);
    for (let i = 0; i < 20; i++) {
      expect(minDistance(await pickNewMemberColor(), team)).toBeGreaterThan(TAG_HUE_MIN_GAP - 0.5);
    }
  });

  it('is hsl(h 65% 58%) as hex, clear of every hue the team uses', async () => {
    const team = ['#10B981', '#3B82F6', '#F59E0B', '#8B5CF6', '#EC4899'];
    for (const color of team) await member(color);
    for (let i = 0; i < 6; i++) {
      const { account, is_new } = await signUp(1000 + i, `newbie${i}`);
      expect(is_new).toBe(true);
      const color = account.tag_color as string;
      expect(color).toMatch(/^#[0-9A-F]{6}$/);
      expect(color).not.toBe('#3B82F6');
      const hsl = hexToHsl(color)!;
      expect(Math.round(hsl.s)).toBe(65);
      expect(Math.round(hsl.l)).toBe(58);
      // 30° clear when the team leaves such a hue; once it doesn't, the farthest hue.
      expect(minDistance(color, team), color).toBeGreaterThan(Math.min(TAG_HUE_MIN_GAP, widestGap(team) / 2) - 0.5);
      // Each new member joins the team the next one avoids.
      team.push(color);
    }
  });

  it('reads the team from every account but the system one, and changes none of them', async () => {
    await member('#10B981', { status: 'pending' });
    await member('#3B82F6', { status: 'suspended' });
    await member('#F59E0B', { role: 'system', name: 'System', status: 'active' });
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.25);
    try {
      expect(await pickNewMemberColor()).toBe(randomTagColor(['#10B981', '#3B82F6'], () => 0.25));
    } finally {
      spy.mockRestore();
    }
    const stored = (await Account.find({}, { tag_color: 1 }).lean()).map((a) => a.tag_color).sort();
    expect(stored).toEqual(['#10B981', '#3B82F6', '#F59E0B']);
  });

  it('a returning member keeps the color they have', async () => {
    const first = await signUp(2001, 'returning');
    await Account.updateOne({ _id: first.account._id }, { $set: { tag_color: '#123456' } });
    const again = await signUp(2001, 'returning');
    expect(again.is_new).toBe(false);
    expect(again.account.tag_color).toBe('#123456');
  });
});
