/** 一行一个开关。 */
export function Toggle({ label, hint, on, disabled, onChange }: { label: string; hint?: string | undefined; on: boolean; disabled?: boolean; onChange(on: boolean): void }) {
  return (
    <label className="field field--row">
      <span><span className="field__label">{label}</span>{hint && <span className="field__hint">{hint}</span>}</span>
      <span className="switch"><input type="checkbox" role="switch" aria-label={label} checked={on} disabled={disabled} onChange={(event) => onChange(event.target.checked)} /><i /></span>
    </label>
  );
}
