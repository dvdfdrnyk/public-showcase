// @vitest-environment jsdom
/**
 * The shared overlay (v2.0.10 rows 3a, 3b, 4, 5c and C1; Q5, Q6): portal,
 * fade in and out, the counted scroll lock, topmost-only Escape, the backdrop,
 * focus, and the z order.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen, cleanup } from '@testing-library/react';
import { useRef, useState } from 'react';
import Overlay, { OVERLAY_EXIT_MS } from './Overlay';
import {
  SCROLL_LOCK_ATTR,
  SCROLL_PAD_ATTR,
  SCROLL_PAD_VAR,
  Z,
  overlayZIndex,
  resetOverlayStackForTests,
} from './overlay-stack';
import { setReducedMotion } from '@/test-utils/reduced-motion';
import { DURATION } from '@/lib/motion';

afterEach(() => {
  cleanup();
  resetOverlayStackForTests();
  vi.useRealTimers();
});

function html() {
  return document.documentElement;
}

function Dialog({
  open,
  onClose,
  title = 'Title',
  dismissible,
  children,
  initialFocus,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  dismissible?: boolean;
  children?: React.ReactNode;
  initialFocus?: React.RefObject<HTMLElement | null>;
}) {
  const id = `t-${title.replace(/\W/g, '')}`;
  return (
    <Overlay open={open} onClose={onClose} labelledBy={id} dismissible={dismissible} initialFocus={initialFocus}>
      <h2 id={id}>{title}</h2>
      {children}
    </Overlay>
  );
}

describe('Overlay: rendering', () => {
  it('renders nothing while closed', () => {
    render(<Dialog open={false} onClose={() => {}} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByTestId('overlay-backdrop')).toBeNull();
  });

  it('is portaled to body, labelled by its visible title, with the test hooks', () => {
    const { container } = render(<Dialog open onClose={() => {}} title="New Project" />);
    const dialog = screen.getByRole('dialog', { name: 'New Project' });
    expect((dialog as HTMLElement).getAttribute('aria-modal')).toBe('true');
    expect((dialog as HTMLElement).getAttribute('data-testid')).toBe('overlay-panel');
    expect(container.contains(dialog)).toBe(false);
    const layer = dialog.closest('[data-overlay-layer]') as HTMLElement;
    expect(layer.parentElement).toBe(document.body);
    expect(screen.getByTestId('overlay-scroller')).toBeTruthy();
    expect(dialog.contains(screen.getByTestId('overlay-scroller'))).toBe(true);
  });

  it('the backdrop is a sibling of the panel, never its parent, with the 65% black and 8 px blur class', () => {
    render(<Dialog open onClose={() => {}} />);
    const backdrop = screen.getByTestId('overlay-backdrop');
    const panel = screen.getByTestId('overlay-panel');
    expect(backdrop.contains(panel)).toBe(false);
    expect(backdrop.parentElement).toBe(panel.closest('[data-overlay-layer]'));
    expect(backdrop.className).toContain('overlay-backdrop');
  });

  it('the image viewer keeps its 90% black with no blur', () => {
    render(
      <Overlay open onClose={() => {}} variant="viewer" ariaLabel="Image viewer">
        <p>img</p>
      </Overlay>,
    );
    const backdrop = screen.getByTestId('overlay-backdrop');
    expect(backdrop.className).toContain('bg-black/90');
    expect(backdrop.className).not.toContain('overlay-backdrop');
  });

  it('the scroller contains its overscroll (3b)', () => {
    render(<Dialog open onClose={() => {}} />);
    expect(screen.getByTestId('overlay-scroller').className).toContain('overscroll-contain');
    expect(screen.getByTestId('overlay-scroller').className).toContain('overflow-y-auto');
  });
});

describe('Overlay: fade (3a), with motion', () => {
  beforeEach(() => {
    setReducedMotion(false);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  });

  it('fades the panel and backdrop in over the base duration, snappy, opacity only', () => {
    render(<Dialog open onClose={() => {}} />);
    const panel = screen.getByTestId('overlay-panel');
    const backdrop = screen.getByTestId('overlay-backdrop');
    expect(panel.className).toContain('opacity-0');
    expect(panel.className).toContain('duration-(--motion-base)');
    expect(panel.className).toContain('ease-(--motion-ease-snappy)');
    expect(panel.className).toContain('transition-opacity');
    expect(panel.className).not.toMatch(/translate|scale/);
    expect(backdrop.className).toContain('duration-(--motion-base)');
    act(() => {
      vi.advanceTimersToNextFrame();
    });
    expect(panel.className).toContain('opacity-100');
    expect(backdrop.className).toContain('opacity-100');
    expect((panel.closest('[data-overlay-layer]') as HTMLElement).getAttribute('data-state')).toBe('open');
  });

  it('stays mounted while it fades out, inert, then unmounts', () => {
    const { rerender } = render(<Dialog open onClose={() => {}} />);
    act(() => {
      vi.advanceTimersToNextFrame();
    });
    rerender(<Dialog open={false} onClose={() => {}} />);
    const panel = screen.getByTestId('overlay-panel');
    const layer = panel.closest('[data-overlay-layer]') as HTMLElement;
    expect((layer as HTMLElement).getAttribute('data-state')).toBe('closing');
    expect(layer.hasAttribute('inert')).toBe(true);
    expect(panel.className).toContain('opacity-0');
    act(() => {
      vi.advanceTimersByTime(OVERLAY_EXIT_MS - 1);
    });
    expect(screen.queryByTestId('overlay-panel')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId('overlay-panel')).toBeNull();
  });

  it('keeps the page locked until the exit has played', () => {
    const { rerender } = render(<Dialog open onClose={() => {}} />);
    expect(html().hasAttribute(SCROLL_LOCK_ATTR)).toBe(true);
    rerender(<Dialog open={false} onClose={() => {}} />);
    expect(html().hasAttribute(SCROLL_LOCK_ATTR)).toBe(true);
    act(() => {
      vi.advanceTimersByTime(DURATION.base);
    });
    expect(html().hasAttribute(SCROLL_LOCK_ATTR)).toBe(false);
  });

  it('the drawer slides its full width and fades, CSS ease-in-out', () => {
    render(
      <Overlay open onClose={() => {}} variant="drawer" ariaLabel="Drawer" scroll={false}>
        <p>list</p>
      </Overlay>,
    );
    const panel = screen.getByTestId('overlay-panel');
    expect(panel.className).toContain('translate-x-full');
    expect(panel.className).toContain('ease-(--motion-ease-css-in-out)');
    expect(screen.getByTestId('overlay-backdrop').className).toContain('ease-(--motion-ease-css-in-out)');
    act(() => {
      vi.advanceTimersToNextFrame();
    });
    expect(panel.className).toContain('translate-x-0');
    expect(panel.className).toContain('opacity-100');
  });
});

describe('Overlay: reduced motion', () => {
  it('shows within a frame and unmounts at once', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    const { rerender } = render(<Dialog open onClose={() => {}} />);
    act(() => {
      vi.advanceTimersToNextFrame();
    });
    expect(screen.getByTestId('overlay-panel').className).toContain('opacity-100');
    rerender(<Dialog open={false} onClose={() => {}} />);
    expect(screen.queryByTestId('overlay-panel')).toBeNull();
    expect(html().hasAttribute(SCROLL_LOCK_ATTR)).toBe(false);
  });
});

describe('Overlay: the scroll lock (3b)', () => {
  it('is counted: a nested overlay closing first leaves the page locked', () => {
    const { rerender } = render(
      <>
        <Dialog open onClose={() => {}} title="A" />
        <Dialog open onClose={() => {}} title="B" />
      </>,
    );
    expect(html().hasAttribute(SCROLL_LOCK_ATTR)).toBe(true);
    rerender(
      <>
        <Dialog open onClose={() => {}} title="A" />
        <Dialog open={false} onClose={() => {}} title="B" />
      </>,
    );
    expect(html().hasAttribute(SCROLL_LOCK_ATTR)).toBe(true);
    rerender(
      <>
        <Dialog open={false} onClose={() => {}} title="A" />
        <Dialog open={false} onClose={() => {}} title="B" />
      </>,
    );
    expect(html().hasAttribute(SCROLL_LOCK_ATTR)).toBe(false);
  });

  it('gives back the width the lock freed (a 6 px scrollbar) as padding, and takes it away on unlock', () => {
    // Before the lock a 6 px scrollbar; once locked, none.
    const clientWidth = vi.spyOn(html(), 'clientWidth', 'get');
    clientWidth.mockImplementation(() =>
      html().hasAttribute(SCROLL_LOCK_ATTR) ? window.innerWidth : window.innerWidth - 6,
    );
    const { unmount } = render(<Dialog open onClose={() => {}} />);
    expect(html().hasAttribute(SCROLL_PAD_ATTR)).toBe(true);
    expect(html().style.getPropertyValue(SCROLL_PAD_VAR)).toBe('6px');
    unmount();
    expect(html().hasAttribute(SCROLL_PAD_ATTR)).toBe(false);
    expect(html().style.getPropertyValue(SCROLL_PAD_VAR)).toBe('');
    clientWidth.mockRestore();
  });

  it('adds no padding when the lock frees no width (overlay scrollbars, a page that does not scroll)', () => {
    const clientWidth = vi.spyOn(html(), 'clientWidth', 'get');
    clientWidth.mockReturnValue(window.innerWidth);
    render(<Dialog open onClose={() => {}} />);
    expect(html().hasAttribute(SCROLL_LOCK_ATTR)).toBe(true);
    expect(html().hasAttribute(SCROLL_PAD_ATTR)).toBe(false);
    expect(html().hasAttribute('data-scroll-gutter')).toBe(false);
    clientWidth.mockRestore();
  });

  it('never touches body.style.overflow (nothing to save or restore)', () => {
    document.body.style.overflow = 'scroll';
    const { unmount } = render(<Dialog open onClose={() => {}} />);
    expect(document.body.style.overflow).toBe('scroll');
    unmount();
    expect(document.body.style.overflow).toBe('scroll');
    document.body.style.overflow = '';
  });
});

describe('Overlay: dismissal (Q5)', () => {
  it('Escape closes it, and a backdrop click closes it', () => {
    const onClose = vi.fn();
    render(<Dialog open onClose={onClose} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('overlay-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('a click inside the panel does not close it', () => {
    const onClose = vi.fn();
    render(<Dialog open onClose={onClose}><button type="button">Inside</button></Dialog>);
    fireEvent.click(screen.getByRole('button', { name: 'Inside' }));
    fireEvent.click(screen.getByTestId('overlay-panel'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Escape closes only the topmost overlay', () => {
    const outer = vi.fn();
    const inner = vi.fn();
    render(
      <>
        <Dialog open onClose={outer} title="Outer" />
        <Dialog open onClose={inner} title="Inner" />
      </>,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(inner).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
  });

  it('Escape goes to the parent once the nested one is closing', () => {
    const outer = vi.fn();
    const inner = vi.fn();
    const { rerender } = render(
      <>
        <Dialog open onClose={outer} title="Outer" />
        <Dialog open onClose={inner} title="Inner" />
      </>,
    );
    rerender(
      <>
        <Dialog open onClose={outer} title="Outer" />
        <Dialog open={false} onClose={inner} title="Inner" />
      </>,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(outer).toHaveBeenCalledTimes(1);
    expect(inner).not.toHaveBeenCalled();
  });

  it('busy (not dismissible): neither Escape nor the backdrop closes it, and Escape does not reach the parent', () => {
    const outer = vi.fn();
    const inner = vi.fn();
    render(
      <>
        <Dialog open onClose={outer} title="Outer" />
        <Dialog open onClose={inner} title="Inner" dismissible={false} />
      </>,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    const backdrops = screen.getAllByTestId('overlay-backdrop');
    fireEvent.click(backdrops[backdrops.length - 1]);
    expect(inner).not.toHaveBeenCalled();
    expect(outer).not.toHaveBeenCalled();
  });

  it('an Escape something inside already handled is left alone', () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose}>
        <input aria-label="field" onKeyDown={(e) => e.key === 'Escape' && e.preventDefault()} />
      </Dialog>,
    );
    fireEvent.keyDown(screen.getByLabelText('field'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('Overlay: z order (row 4, C1)', () => {
  it('sits above the nav (50) and the banner (45), below toasts (150); nested ones go higher', () => {
    render(
      <>
        <Dialog open onClose={() => {}} title="Outer" />
        <Dialog open onClose={() => {}} title="Inner" />
      </>,
    );
    const [a, b] = screen.getAllByTestId('overlay-panel').map(
      (p) => Number((p.closest('[data-overlay-layer]') as HTMLElement).style.zIndex),
    );
    expect(a).toBe(Z.overlay);
    expect(b).toBe(Z.overlay + 1);
    expect(a).toBeGreaterThan(Z.nav);
    expect(Z.nav).toBeGreaterThan(Z.banner);
    expect(b).toBeLessThan(Z.toast);
    expect(overlayZIndex(500)).toBe(Z.overlayMax);
    expect(Z.overlayMax).toBeLessThan(Z.toast);
  });
});

describe('Overlay: focus (Q6)', () => {
  function Opener({ initial }: { initial?: boolean }) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLButtonElement>(null);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>Open</button>
        <Dialog open={open} onClose={() => setOpen(false)} initialFocus={initial ? ref : undefined}>
          <button type="button">First</button>
          <button type="button" ref={ref}>Second</button>
          <button type="button" onClick={() => setOpen(false)}>Last</button>
        </Dialog>
      </>
    );
  }

  it('focuses the scroller on open (so the keys scroll the content)', async () => {
    render(<Opener />);
    const opener = screen.getByRole('button', { name: 'Open' });
    opener.focus();
    fireEvent.click(opener);
    expect(document.activeElement).toBe(screen.getByTestId('overlay-scroller'));
  });

  it('from the scroller, Tab goes to the first stop and Shift+Tab to the last', () => {
    render(<Opener />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }));
    screen.getByTestId('overlay-scroller').focus();
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Last' }));
  });

  it('focuses initialFocus when given', () => {
    render(<Opener initial />);
    const opener = screen.getByRole('button', { name: 'Open' });
    opener.focus();
    fireEvent.click(opener);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Second' }));
  });

  it('Tab wraps inside the panel', () => {
    render(<Opener />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const last = screen.getByRole('button', { name: 'Last' });
    last.focus();
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }));
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('gives focus back to the opener on close', async () => {
    render(<Opener />);
    const opener = screen.getByRole('button', { name: 'Open' });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole('button', { name: 'Last' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});
