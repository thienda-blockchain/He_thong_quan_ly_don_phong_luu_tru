"use client";

import { useActionState } from "react";

type State = { ok?: boolean; error?: string; message?: string };

export function ActionForm({
  action,
  submitLabel,
  tone = "default",
  children,
}: {
  action: (prev: State, formData: FormData) => Promise<State>;
  submitLabel: string;
  tone?: "default" | "danger";
  children?: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState<State, FormData>(action, {});
  const btn = tone === "danger" ? "border border-red-300 bg-white text-red-700" : "bg-slate-900 text-white";
  return (
    <form action={formAction} className="space-y-3">
      {children}
      {state.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          ✕ {state.error}
        </p>
      )}
      {state.ok && (
        <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
          ✔ {state.message}
        </p>
      )}
      <button type="submit" disabled={pending} className={`h-12 rounded-lg px-5 font-semibold disabled:opacity-60 ${btn}`}>
        {pending ? "Đang xử lý…" : submitLabel}
      </button>
    </form>
  );
}
