/**
 * Returns an onKeyDown handler that wraps selected text with markdown/HTML syntax.
 * Ctrl+B (or Cmd+B): **bold**
 * Ctrl+I (or Cmd+I): _italic_
 * Ctrl+U (or Cmd+U): <u>underline</u>
 *
 * @param getValue - getter for the current textarea string value
 * @param setValue - setter that receives the new string value
 */
export function makeMarkdownKeyHandler(
  getValue: () => string,
  setValue: (value: string) => void,
) {
  return function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (!e.ctrlKey && !e.metaKey) return;

    const textarea = e.currentTarget;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const value = getValue();
    const selected = value.slice(start, end);

    let prefix: string | null = null;
    let suffix: string | null = null;

    if (e.key === 'b' || e.key === 'B') {
      prefix = '**'; suffix = '**';
    } else if (e.key === 'i' || e.key === 'I') {
      prefix = '_'; suffix = '_';
    } else if (e.key === 'u' || e.key === 'U') {
      prefix = '<u>'; suffix = '</u>';
    }

    if (!prefix) return;

    e.preventDefault();

    const wrapped = `${prefix}${selected}${suffix}`;
    const newValue = value.slice(0, start) + wrapped + value.slice(end);
    setValue(newValue);

    const newStart = start + prefix.length;
    const newEnd = newStart + selected.length;
    requestAnimationFrame(() => {
      textarea.setSelectionRange(newStart, newEnd);
    });
  };
}
