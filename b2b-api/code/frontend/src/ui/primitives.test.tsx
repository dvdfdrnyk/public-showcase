import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Button, Card, Badge } from './primitives';

/**
 * Design-system wiring spec.
 *
 * The Phase-9 developer dashboard was restyled onto the 23 STREET app surface
 * (src/design-system/app.css + colors_and_type.css). The shared primitives must
 * route through the canonical `.standard-*` class vocabulary rather than the old
 * bespoke inline GitHub-dark styling. These assert the class API (stable) — not
 * colors/fonts (brittle) — so a regression back to off-system styling fails here.
 */
describe('design-system primitives', () => {
  it('maps Button variants onto the canonical .standard-button-* classes', () => {
    render(
      <>
        <Button variant="primary">Generate</Button>
        <Button variant="ghost">Cancel</Button>
        <Button variant="danger">Revoke</Button>
      </>,
    );
    // Primary = transparent square Ivory-border CTA (inverts on hover).
    expect(screen.getByText('Generate')).toHaveClass('standard-button-primary');
    expect(screen.getByText('Cancel')).toHaveClass('standard-button-ghost');
    // Danger layers a sole-use Error state on the secondary (Charcoal/Ash) base.
    expect(screen.getByText('Revoke')).toHaveClass('standard-button-secondary');
  });

  it('renders Card as a .standard-card surface', () => {
    render(<Card>body</Card>);
    expect(screen.getByText('body')).toHaveClass('standard-card');
  });

  it('renders Badge as a .standard-badge pill', () => {
    render(<Badge tone="success">active</Badge>);
    expect(screen.getByText('active')).toHaveClass('standard-badge');
  });
});
