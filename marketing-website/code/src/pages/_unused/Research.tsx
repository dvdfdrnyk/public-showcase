import { useState } from "react";

const DATASETS = [
  {
    title: "Energy",
    description:
      "Central driver of economic activity, ensuring long-term value creation via steady, cash-flow-producing assets, while evaluating unique catalysts emerging from evolving policies and geopolitical events influencing global energy markets.",
    tags: ["Oil & Gas", "Utilities", "Metals & Mining", "Alternative Fuels"],
  },
  {
    title: "Healthcare",
    description:
      "High barrier to entry industry that exhibits stable, inelastic, and non-cyclical demand, with constant innovation and R&D reinforcing competitive advantages, and long-acting patents ensuring sustained revenue and cash flow visibility, making these companies less prone to extended valuations vs. other investable areas.",
    tags: ["Pharma", "BioTech", "Insurers", "Instruments & Supplies"],
  },
  {
    title: "Technology",
    description:
      "Core enabler of modern data and connectivity, where robust unit economics, ecosystem scale, and mission-critical workflows create outsized incremental margins driven by compounding cash flows, while valuation outcomes remain anchored to the pace of technological change and execution.",
    tags: ["Semiconductors", "SaaS & Infrastructure", "Hardware", "Electronics"],
  },
  {
    title: "Consumers",
    description:
      "Central reflection of household spending and end-market behaviors across essential and discretionary categories, where brand equity and pricing power shape consumer confidence, elasticity, and competitive positioning amid continuous macro shifts.",
    tags: ["Retail", "Cyclical", "Discretionary", "Defensive"],
  },
];

const Research = () => {
  const [listView, setListView] = useState(true);

  return (
    <div className="pt-20">
      <section className="py-12">
        <div className="editorial-container-wide animate-fast-fade-in">

          {/* Page header */}
          <div className="text-left mb-6 animate-fade-in">
            <h1 className="font-display text-ivory text-[clamp(22px,3vw,34px)] leading-[1.4] mb-6">
              Research
            </h1>
          </div>

          <div className="mb-8">
            <div className="section-divider mb-6" />

            {/* View toggle — hidden on mobile (single-column only) */}
            <div className="hidden sm:flex justify-end mb-10">
              <button
                className="btn-primary !py-2 !px-5 !text-xs"
                onClick={() => setListView((v) => !v)}
              >
                <span>{listView ? "Switch to Grid" : "Switch to List"}</span>
              </button>
            </div>

            {/* Dataset grid */}
            <div className={listView ? "grid grid-cols-1 gap-6" : "grid grid-cols-1 md:grid-cols-2 gap-6"}>
              {DATASETS.map((dataset) => (
                <DatasetCard key={dataset.title} {...dataset} />
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

interface DatasetCardProps {
  title: string;
  description: string;
  tags: string[];
}

const DatasetCard = ({ title, description, tags }: DatasetCardProps) => {
  const handleRequestAccess = () => {
    window.location.href = `mailto:hello@example.com?subject=Access Request: ${encodeURIComponent(title)}&body=I would like to request access to the ${encodeURIComponent(title)} dataset.`;
  };

  return (
    <div className="group bg-charcoal border border-ash hover:border-stone/50 transition-all duration-500 animate-fade-in p-8">
      {/* Tags */}
      <div className="flex flex-wrap gap-2 mb-5">
        {tags.map((tag) => (
          <span
            key={tag}
            className="font-inter text-stone border border-stone/40 px-2 py-0.5"
            style={{ fontSize: "10px", letterSpacing: "0.12em", textTransform: "uppercase" }}
          >
            {tag}
          </span>
        ))}
      </div>

      {/* Title */}
      <h3
        className="font-inter text-ivory mb-3 group-hover:text-silver transition-colors duration-300"
        style={{ fontSize: "18px", letterSpacing: "0.05em", textTransform: "uppercase" }}
      >
        {title}
      </h3>

      {/* Description */}
      <p className="font-inter text-stone text-sm leading-relaxed mb-7">
        {description}
      </p>

      {/* CTA */}
      <button onClick={handleRequestAccess} className="btn-primary !py-2.5 !px-6 !text-xs">
        <span>Request Access</span>
      </button>
    </div>
  );
};

export default Research;
