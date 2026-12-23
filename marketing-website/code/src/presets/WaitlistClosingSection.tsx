import { WaitlistRequestForm } from './waitlist';

export default function WaitlistClosingSection() {
  return (
    <section
      data-section="closing-cta"
      className="bg-midnight px-8 md:px-16"
      style={{ paddingTop: '64px', paddingBottom: '64px' }}
    >
      <div className="max-w-2xl mx-auto flex flex-col items-center text-center gap-8">
        {/* Headline -- per UI-SPEC: Playfair Display, 48px desktop, ivory */}
        <h2
          className="font-playfair italic text-ivory font-normal leading-tight"
          style={{ fontSize: 'clamp(32px, 5vw, 48px)' }}
        >
          The New Standard of Credit.
        </h2>

        {/* Subhead -- per UI-SPEC Copywriting Contract */}
        <p className="font-inter text-stone text-xs uppercase tracking-[0.28em]">
          Your portfolio, unlocked.
        </p>

        {/* CTA -- per D-03: ctaSource="closing" for analytics differentiation */}
        <WaitlistRequestForm ctaSource="closing" />
      </div>
    </section>
  );
}
