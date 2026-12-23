// @vitest-environment jsdom
/**
 * Avatar (v2.0.10 row 2b): initials in dark or light text by contrast with
 * the tag color (readableTextColor), keeping Avatar's own first-and-last
 * initials rule; the picture keeps its tag-colored ring.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import Avatar from './Avatar';

afterEach(() => cleanup());

describe('Avatar initials', () => {
  it('are dark on a light fill and light on a dark fill', () => {
    render(<Avatar name="Mira Okafor" tagColor="#F59E0B" />);
    const amber = screen.getByLabelText('Mira Okafor');
    expect(amber.textContent).toBe('MO');
    expect(amber.style.color).toBe('rgb(18, 18, 18)');
    cleanup();

    render(<Avatar name="Theo Q Marlowe" tagColor="#1E3A8A" />);
    const navy = screen.getByLabelText('Theo Q Marlowe');
    expect(navy.textContent).toBe('TM');
    expect(navy.style.color).toBe('rgb(239, 236, 231)');
  });

  it('use the gray fallback fill without a tag color', () => {
    render(<Avatar name="Sana" />);
    const el = screen.getByLabelText('Sana');
    expect(el.style.backgroundColor).toBe('rgb(107, 114, 128)');
    expect(el.textContent).toBe('S');
  });

  it('a picture keeps its tag-colored ring', () => {
    render(<Avatar name="Ada" avatarUrl="https://avatars.githubusercontent.com/u/1" tagColor="#10B981" />);
    expect((screen.getByAltText('Ada') as HTMLImageElement).style.border).toBe('2px solid rgb(16, 185, 129)');
  });
});
