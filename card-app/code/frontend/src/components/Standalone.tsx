interface StandaloneProps {
  className?: string;
  width?: number;
  height?: number;
}

// Aspect ratio of the "23" glyph extracted from the master wordmark.
// The "2" extends from x ≈ 0 → 33; the "3" picks up at x ≈ 42 → 77.
const ASPECT = 78 / 54;

function Standalone({ className, width, height }: Readonly<StandaloneProps>) {
  // Mirror the Wordmark sizing convention — pin either dimension and the
  // other is derived from the aspect ratio so the glyph never distorts.
  const w = width ?? (height !== undefined ? height * ASPECT : 78);
  const h = height ?? (width !== undefined ? width / ASPECT : 54);

  return (
    <svg
      className={className}
      width={`${w}px`}
      height={`${h}px`}
      viewBox="0 0 78 54"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="m33.182 42.718-3.65 9.68H0v-1.436a320 320 0 0 0 7.547-7.177 111 111 0 0 0 7.752-8.326q3.69-4.39 6.03-8.9 2.337-4.554 2.337-8.86 0-2.913-1.19-5.414-1.188-2.502-3.404-4.02-2.215-1.558-5.29-1.558-4.266 0-7.014 2.296Q4.06 11.3 2.707 15.197H1.395q.78-6.07 4.306-10.131 3.528-4.06 10.008-4.06 3.815 0 7.055 1.681 3.28 1.641 5.25 4.635 2.01 2.994 2.01 6.972 0 3.692-1.682 7.424a35.8 35.8 0 0 1-4.143 7.014q-2.46 3.28-4.922 5.906a699 699 0 0 0-5.578 6.153 92 92 0 0 1-5.824 5.947h13.084q2.83 0 4.717-.205 1.887-.246 3.322-1.067 1.436-.861 2.748-2.748zm41.542-6.972q0 5.824-2.748 9.72-2.707 3.897-7.219 5.865-4.512 1.97-9.967 1.97-1.353-.001-3.404-.206t-3.691-1.066q-1.6-.861-1.6-2.748 0-1.149.943-1.887.945-.738 2.01-.738 1.6 0 3.2.861 1.64.86 3.445 1.723 1.845.861 4.101.861 2.667 0 4.758-1.353a10.1 10.1 0 0 0 3.363-3.61 9.95 9.95 0 0 0 1.23-4.84q0-4.43-1.968-7.218-1.927-2.83-5.25-4.184-3.281-1.353-7.342-1.395v-1.189a14 14 0 0 0 5.62-1.928q2.583-1.599 4.142-4.101 1.6-2.544 1.6-5.702 0-3.609-2.256-6.029-2.215-2.42-5.989-2.42-3.157 0-5.537 1.764-2.38 1.722-4.06 4.389l-1.272-.575q1.435-3.034 3.159-5.455 1.763-2.42 4.265-3.814 2.502-1.436 6.153-1.436 3.035 0 5.7 1.19 2.667 1.148 4.307 3.445Q72.1 7.936 72.1 11.26q0 3.403-2.174 6.275-2.133 2.87-4.553 5.045 9.352 3.405 9.352 13.166"
        fill="currentColor"
      />
    </svg>
  );
}

export default Standalone;
