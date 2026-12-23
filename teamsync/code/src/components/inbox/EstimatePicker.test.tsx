// @vitest-environment jsdom
/**
 * Tests for the Plan 20-01 (PC-05 Timeline) C-32 extension of EstimatePicker.
 *
 * Cases (CONTEXT Area #2 / D-PP-20-04):
 *   A. point→range auto-fills high = low + 1 (same unit).
 *   B. auto-fill clamps at the unit ceiling (24h → 23h..24h).
 *   C. per-unit max enforced — hours: typed high never emitted above 24.
 *   D. per-unit max differs by unit — days: max accepted 31.
 *   E. unit allowlist unchanged — exactly hours/days/weeks/months.
 *   F. emit shape unchanged — point { value, unit } / range { low, high, unit }.
 *
 * Controlled wrapper holds value state + forwards onChange so the picker drives
 * the same value/onChange contract its real consumers do.
 */

import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import EstimatePicker from './EstimatePicker';
import type { EstimateValue } from '@/lib/inbox/rollup';

function ControlledPicker({
  initial,
  onEmit,
}: {
  initial: EstimateValue | null;
  onEmit: (v: EstimateValue | null) => void;
}) {
  const [value, setValue] = useState<EstimateValue | null>(initial);
  return (
    <EstimatePicker
      value={value}
      onChange={(next) => {
        setValue(next);
        onEmit(next);
      }}
    />
  );
}

function lastEmit(onEmit: ReturnType<typeof vi.fn>): EstimateValue {
  return onEmit.mock.calls.at(-1)?.[0] as EstimateValue;
}

describe('EstimatePicker — C-32 range auto-fill (Plan 20-01)', () => {
  it('Test A: point→range auto-fills high = low + 1 (same unit)', () => {
    const onEmit = vi.fn();
    render(<ControlledPicker initial={{ value: 4, unit: 'hours' }} onEmit={onEmit} />);

    fireEvent.click(screen.getByRole('button', { name: /^range$/i }));

    expect(lastEmit(onEmit)).toEqual({ low: 4, high: 5, unit: 'hours' });
  });

  it('Test B: auto-fill clamps at unit ceiling (24h → 23h..24h)', () => {
    const onEmit = vi.fn();
    render(<ControlledPicker initial={{ value: 24, unit: 'hours' }} onEmit={onEmit} />);

    fireEvent.click(screen.getByRole('button', { name: /^range$/i }));

    expect(lastEmit(onEmit)).toEqual({ low: 23, high: 24, unit: 'hours' });
  });

  it('Test C: per-unit max enforced — hours, typed high never exceeds 24', () => {
    const onEmit = vi.fn();
    render(<ControlledPicker initial={{ low: 2, high: 3, unit: 'hours' }} onEmit={onEmit} />);

    fireEvent.change(screen.getByLabelText('Estimate high'), {
      target: { value: '30' },
    });

    const emitted = lastEmit(onEmit) as { low: number; high: number; unit: string };
    expect(emitted.high).toBeLessThanOrEqual(24);
    expect(emitted.high).toBe(24);
  });

  it('Test D: per-unit max differs by unit — days max 31', () => {
    const onEmit = vi.fn();
    render(<ControlledPicker initial={{ low: 2, high: 3, unit: 'days' }} onEmit={onEmit} />);

    fireEvent.change(screen.getByLabelText('Estimate high'), {
      target: { value: '40' },
    });

    const emitted = lastEmit(onEmit) as { high: number };
    expect(emitted.high).toBe(31);
  });

  it('Test E: unit allowlist unchanged — exactly hours/days/weeks/months', () => {
    render(<ControlledPicker initial={{ value: 1, unit: 'hours' }} onEmit={vi.fn()} />);
    const select = screen.getByLabelText('Estimate unit') as HTMLSelectElement;
    const opts = Array.from(select.options).map((o) => o.value);
    expect(opts).toEqual(['hours', 'days', 'weeks', 'months']);
    expect(opts).not.toContain('minutes');
    expect(opts).not.toContain('years');
    expect(opts).not.toContain('seconds');
  });

  it('Test F: emit shape unchanged — point { value, unit }, range { low, high, unit }', () => {
    const onEmit = vi.fn();
    render(<ControlledPicker initial={{ value: 4, unit: 'hours' }} onEmit={onEmit} />);

    // point emit
    fireEvent.change(screen.getByLabelText('Estimate value'), {
      target: { value: '5' },
    });
    const pointEmit = lastEmit(onEmit);
    expect(pointEmit).toHaveProperty('value');
    expect(pointEmit).toHaveProperty('unit');
    expect(pointEmit).not.toHaveProperty('low');

    // range emit
    fireEvent.click(screen.getByRole('button', { name: /^range$/i }));
    const rangeEmit = lastEmit(onEmit);
    expect(rangeEmit).toHaveProperty('low');
    expect(rangeEmit).toHaveProperty('high');
    expect(rangeEmit).toHaveProperty('unit');
    expect(rangeEmit).not.toHaveProperty('value');
  });
});

describe('EstimatePicker — input limits', () => {
  it('point input: per-unit min/max with a half-unit step', () => {
    render(<ControlledPicker initial={{ value: 2, unit: 'hours' }} onEmit={vi.fn()} />);
    const input = screen.getByLabelText('Estimate value') as HTMLInputElement;
    expect([input.min, input.max, input.step]).toEqual(['1', '24', '0.5']);
    fireEvent.change(screen.getByLabelText('Estimate unit'), { target: { value: 'months' } });
    expect([input.min, input.max, input.step]).toEqual(['1', '12', '0.5']);
  });

  it('range inputs: per-unit min/max with a half-unit step', () => {
    render(<ControlledPicker initial={{ low: 2, high: 3, unit: 'weeks' }} onEmit={vi.fn()} />);
    for (const label of ['Estimate low', 'Estimate high']) {
      const input = screen.getByLabelText(label) as HTMLInputElement;
      expect([input.min, input.max, input.step]).toEqual(['1', '52', '0.5']);
    }
  });

  it('a low typed above the high pulls the high up to it when the field is left', () => {
    const onEmit = vi.fn();
    render(<ControlledPicker initial={{ low: 2, high: 3, unit: 'days' }} onEmit={onEmit} />);
    const low = screen.getByLabelText('Estimate low');
    fireEvent.change(low, { target: { value: '10' } });
    fireEvent.blur(low);
    expect(lastEmit(onEmit)).toEqual({ low: 10, high: 10, unit: 'days' });
  });

  it('a high typed below the low pulls the low down to it when the field is left', () => {
    const onEmit = vi.fn();
    render(<ControlledPicker initial={{ low: 5, high: 8, unit: 'hours' }} onEmit={onEmit} />);
    const high = screen.getByLabelText('Estimate high');
    // Typing 12 passes through 1 on the way; only the value left in the field counts.
    fireEvent.change(high, { target: { value: '1' } });
    fireEvent.change(high, { target: { value: '12' } });
    fireEvent.blur(high);
    expect(lastEmit(onEmit)).toEqual({ low: 5, high: 12, unit: 'hours' });

    fireEvent.change(high, { target: { value: '3' } });
    fireEvent.blur(high);
    expect(lastEmit(onEmit)).toEqual({ low: 3, high: 3, unit: 'hours' });
  });
});
