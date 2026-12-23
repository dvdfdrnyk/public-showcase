import { Toaster as Sonner, toast } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

// 23 STREET toaster (req 14). The SUS app is always the dark institutional register,
// so the theme is fixed to "dark" (no next-themes dependency — D-03 keeps the FE stack
// lean). Toasts are a Charcoal panel with an Ash border + Silver text, driven entirely
// from the token utility classes — no hex.
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="dark"
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-charcoal group-[.toaster]:text-silver group-[.toaster]:border-ash group-[.toaster]:rounded-md group-[.toaster]:shadow-lg",
          description: "group-[.toast]:text-stone",
          actionButton: "group-[.toast]:bg-transparent group-[.toast]:border group-[.toast]:border-ivory group-[.toast]:text-ivory",
          cancelButton: "group-[.toast]:bg-transparent group-[.toast]:text-stone",
        },
      }}
      {...props}
    />
  );
};

export { Toaster, toast };
