// Temporary notice shown after any waitlist submit on this archived copy.
// Fixed to the viewport, so it never shifts the page layout; it sits above
// the waitlist modal (z-[100]) and the archived-copy bar (bottom of the
// viewport), and ignores pointer events while hidden.
export default function ClosedNoticeToast({
  visible,
}: Readonly<{ visible: boolean }>) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={
        "fixed bottom-14 left-1/2 z-[110] w-[min(92vw,30rem)] -translate-x-1/2 " +
        "rounded-lg border border-hairline bg-charcoal/95 px-5 py-3 shadow-lg " +
        "backdrop-blur-sm transition-all duration-300 ease-out " +
        (visible
          ? "translate-y-0 opacity-100"
          : "pointer-events-none translate-y-3 opacity-0")
      }
    >
      {visible && (
        <p className="text-center font-inter text-[13px] leading-snug text-ivory">
          This is an archived copy of the 23 Street website. 23 Street is no
          longer operating, so the waitlist is closed and your request was not
          sent anywhere.
        </p>
      )}
    </div>
  );
}
