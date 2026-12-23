export default function SectionLabel({
  text,
  className = "",
}: Readonly<{
  text: string;
  className?: string;
}>) {
  return (
    <div className={`flex items-center gap-3 mt-8 mb-12 ${className}`}>
      <div className="h-px w-10 bg-ivory/70" />
      <span className="font-inter text-ivory text-xs uppercase tracking-[0.28em]">
        {text}
      </span>
    </div>
  );
}
