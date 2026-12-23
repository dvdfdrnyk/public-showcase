// @vitest-environment jsdom
/**
 * ImageLightbox on the shared overlay (v2.0.10): the viewer keeps its 90%
 * black with no blur, uses the shared lock and Escape, and a click inside
 * its delete confirmation no longer closes the viewer behind it (the
 * confirmation used to sit inside the viewer's click-outside handler, so
 * React's bubbling closed both).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import ImageLightbox from './ImageLightbox';
import { resetOverlayStackForTests } from './ui/overlay-stack';

afterEach(() => {
  cleanup();
  resetOverlayStackForTests();
});

const images = [
  { src: '/api/files/aaaaaaaaaaaaaaaaaaaaaaaa', fileId: 'aaaaaaaaaaaaaaaaaaaaaaaa' },
  { src: '/api/files/bbbbbbbbbbbbbbbbbbbbbbbb', fileId: 'bbbbbbbbbbbbbbbbbbbbbbbb' },
];

function renderViewer(over: Partial<React.ComponentProps<typeof ImageLightbox>> = {}) {
  const props = {
    images,
    index: 0,
    onNavigate: vi.fn(),
    onClose: vi.fn(),
    onDelete: vi.fn(),
    ...over,
  };
  render(<ImageLightbox {...props} />);
  return props;
}

describe('ImageLightbox', () => {
  it('Cancel in the delete confirmation closes only the confirmation, not the viewer', () => {
    const props = renderViewer();
    fireEvent.click(screen.getByRole('button', { name: 'Delete image' }));
    expect(screen.getByText('Confirm Delete')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(props.onClose).not.toHaveBeenCalled();
    expect(screen.queryByText('Confirm Delete')).toBeNull();
  });

  it("a click on the confirmation's backdrop does not close the viewer either", () => {
    const props = renderViewer();
    fireEvent.click(screen.getByRole('button', { name: 'Delete image' }));
    const backdrops = screen.getAllByTestId('overlay-backdrop');
    fireEvent.click(backdrops[backdrops.length - 1]);
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('Escape with the confirmation open closes the confirmation only; a second Escape closes the viewer', () => {
    const props = renderViewer();
    fireEvent.click(screen.getByRole('button', { name: 'Delete image' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByText('Confirm Delete')).toBeNull();
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('arrows move between images, but not while the confirmation is open', () => {
    const props = renderViewer();
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(props.onNavigate).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole('button', { name: 'Delete image' }));
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(props.onNavigate).toHaveBeenCalledTimes(1);
  });

  it('a click outside the image closes it; a click on the image does not', () => {
    const props = renderViewer();
    const panel = screen.getByTestId('overlay-panel');
    fireEvent.click(panel.querySelector('img')!);
    expect(props.onClose).not.toHaveBeenCalled();
    fireEvent.click(panel);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps its 90% black with no blur, and locks the page', () => {
    renderViewer();
    const backdrop = screen.getAllByTestId('overlay-backdrop')[0];
    expect(backdrop.className).toContain('bg-black/90');
    expect(backdrop.className).not.toContain('overlay-backdrop');
    expect(document.documentElement.hasAttribute('data-scroll-locked')).toBe(true);
  });
});
