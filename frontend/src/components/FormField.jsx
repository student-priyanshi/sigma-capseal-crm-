export default function FormField({ id, label, required = false, hint, error, children }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 flex items-center gap-1 text-sm font-medium text-slate-700">
        <span>{label}</span>
        {required ? <span className="text-rose-600" aria-hidden="true">*</span> : null}
      </label>
      {children}
      {error ? <p className="mt-1.5 text-xs font-medium text-rose-700">{error}</p> : null}
      {hint && !error ? <p className="mt-1.5 text-xs leading-5 text-slate-500">{hint}</p> : null}
    </div>
  );
}
