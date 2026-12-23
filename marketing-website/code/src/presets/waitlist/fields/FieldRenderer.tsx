import type { Field } from "../schema";
import { TextField } from "./TextField";
import { TextareaField } from "./TextareaField";
import { SelectField } from "./SelectField";
import { MultiSelectField } from "./MultiSelectField";
import { TagSelectField } from "./TagSelectField";

interface FieldRendererProps {
  field: Field;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}

export function FieldRenderer(props: Readonly<FieldRendererProps>) {
  const { field } = props;
  switch (field.type) {
    case "textarea":
      return <TextareaField {...props} />;
    case "select":
      return <SelectField {...props} />;
    case "multiselect":
      return <MultiSelectField {...props} />;
    case "tagselect":
      return <TagSelectField {...props} />;
    case "text":
    case "email":
    case "tel":
      return <TextField {...props} />;
  }
}
