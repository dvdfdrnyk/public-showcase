// Schema-driven waitlist modal configuration.
//
// Adding/removing/reordering fields is an edit to `waitlistSchema` only —
// the Wizard, field components, validation, and submit envelope all derive
// from this file.

export type FieldType =
  | "text"
  | "email"
  | "tel"
  | "textarea"
  | "select"
  | "multiselect"
  | "tagselect";

export interface FieldOption {
  value: string;
  label: string;
}

export interface Field {
  name: string;
  label: string;
  type: FieldType;
  required: boolean;
  placeholder?: string;
  options?: FieldOption[]; // required when type === "select"
  autocomplete?: string;
  maxLength?: number;
  helpText?: string;
  singleSelect?: boolean; // multiselect type only — restricts to one selection at a time
}

export interface Step {
  id: string;
  title: string;
  subtitle?: string;
  footerNote?: string;
  fieldsLayout?: "row" | "col";
  fields: Field[];
}

export const waitlistSchema: Step[] = [
  {
    id: "contact",
    title: "Contact Info",
    subtitle: "Update these any time.",
    fieldsLayout: "row",
    fields: [
      {
        name: "name",
        label: "Name",
        type: "text",
        required: true,
        placeholder: "Your name",
        autocomplete: "name",
      },
      {
        name: "email",
        label: "Email",
        type: "email",
        required: true,
        placeholder: "name@email.com",
        autocomplete: "email",
      },
    ],
  },
  {
    id: "details",
    title: "Your spot is reserved.",
    subtitle:
      "Your answers help shape the product. All questions are optional.",
    fields: [
      {
        name: "brokerage",
        label: "Where You Invest",
        type: "multiselect",
        required: false,
        placeholder: "Select all that apply",
        options: [
          { value: "ally", label: "Ally Invest" },
          { value: "betterment", label: "Betterment" },
          { value: "schwab", label: "Charles Schwab" },
          { value: "etrade", label: "E*TRADE" },
          { value: "fidelity", label: "Fidelity" },
          { value: "ibkr", label: "Interactive Brokers (IBKR)" },
          { value: "jpmorgan", label: "JP Morgan" },
          { value: "merrill", label: "Merrill Edge" },
          { value: "morgan_stanley", label: "Morgan Stanley" },
          { value: "robinhood", label: "Robinhood" },
          { value: "sofi", label: "SoFi Invest" },
          { value: "tastytrade", label: "Tastytrade" },
          { value: "td_ameritrade", label: "TD Ameritrade" },
          { value: "vanguard", label: "Vanguard" },
          { value: "webull", label: "Webull" },
          { value: "wealthfront", label: "Wealthfront" },
          { value: "other", label: "Other" },
        ],
      },
      {
        name: "portfolio_size",
        label: "Total Portfolio Value",
        type: "tagselect",
        required: false,
        options: [
          { value: "under_25k", label: "Under $25K" },
          { value: "25k_100k", label: "$25K - $100K" },
          { value: "100k_500k", label: "$100K - $500K" },
          { value: "500k_plus", label: "$500K+" },
        ],
      },
      {
        name: "role",
        label: "Your Professional Background",
        type: "multiselect",
        singleSelect: true,
        required: false,
        placeholder: "Select one",
        options: [
          { value: "finance", label: "Finance or Investment Professional" },
          { value: "founder", label: "Founder or Business Owner" },
          { value: "tech", label: "Technology or Engineering" },
          { value: "law", label: "Law" },
          { value: "healthcare", label: "Medicine or Healthcare" },
          { value: "consulting", label: "Consulting or Professional Services" },
          { value: "real_estate", label: "Real Estate" },
          { value: "creative_media", label: "Creative or Media" },
          { value: "other", label: "Other" },
        ],
      },
    ],
  },
];

export type FormData = Record<string, string>;

export function initialFormData(): FormData {
  const data: FormData = {};
  for (const step of waitlistSchema) {
    for (const field of step.fields) {
      data[field.name] = "";
    }
  }
  return data;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateField(field: Field, value: string): string | null {
  const trimmed = value.trim();
  if (field.required && trimmed.length === 0) {
    return "This field is required.";
  }
  if (trimmed.length === 0) return null; // optional + empty = valid
  if (field.type === "email" && !EMAIL_RE.test(trimmed)) {
    return "Enter a valid email address.";
  }
  if (field.maxLength && trimmed.length > field.maxLength) {
    return `Must be ${field.maxLength} characters or fewer.`;
  }
  return null;
}

export function validateStep(
  step: Step,
  data: FormData,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of step.fields) {
    const err = validateField(field, data[field.name] ?? "");
    if (err) errors[field.name] = err;
  }
  return errors;
}
