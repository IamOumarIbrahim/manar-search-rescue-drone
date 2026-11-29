import { useCallback, useState } from "react";
import type { CommandStatus, ManarCommandPayload } from "@shared/contracts";
import { sendJsonRaw } from "./api";
import { useConfirm, type ConfirmRequest } from "./components/ui/ConfirmDialog";
import { useToasts } from "./components/ui/Toasts";
import { useI18n, type TranslationKey } from "./i18n";

export interface CommandOptions {
  confirm?: ConfirmRequest;
  /** Plain name for the toast; defaults to the first command's name. */
  label?: string;
}
export type Send = (cmd: ManarCommandPayload, opts?: CommandOptions) => Promise<CommandStatus | null>;
export type Run = (cmds: ManarCommandPayload[], opts?: CommandOptions) => Promise<CommandStatus[] | null>;

async function post(cmd: ManarCommandPayload): Promise<{ status: CommandStatus | null; note: string }> {
  try {
    const { body } = await sendJsonRaw<CommandStatus & { error?: string }>("POST", "/api/core/command", cmd);
    if (body && typeof body === "object" && "outcome" in body) return { status: body, note: body.note ?? body.outcome };
    return { status: null, note: (body as { error?: string } | null)?.error ?? "?" };
  } catch (err) {
    return { status: null, note: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Sends MANAR core commands through the bridge queue, after one optional
 * confirmation, and reports the outcome in plain words. A sequence stops at
 * the first command the core did not apply.
 */
export function useCommand(): { send: Send; run: Run; busy: boolean } {
  const { t } = useI18n();
  const toast = useToasts();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);

  const run = useCallback<Run>(
    async (cmds, opts = {}) => {
      if (cmds.length === 0) return [];
      if (opts.confirm && !(await confirm(opts.confirm))) return null;
      const name = (c: ManarCommandPayload) => t(`cmd.${c.command}` as TranslationKey);
      const label = opts.label ?? name(cmds[0]);
      setBusy(true);
      const pending = toast.show("pending", t("cmd.sending", { cmd: label }));
      const done: CommandStatus[] = [];
      try {
        for (const cmd of cmds) {
          const { status, note } = await post(cmd);
          if (status) done.push(status);
          if (status?.outcome === "acked_applied") continue;
          if (status?.outcome === "acked_no_effect" && cmds.length === 1) toast.show("info", t("cmd.noChange", { cmd: label }), pending);
          else toast.show("error", t("cmd.failed", { cmd: name(cmd), note }), pending);
          return done;
        }
        toast.show("ok", t("cmd.done", { cmd: label }), pending);
        return done;
      } finally {
        setBusy(false);
      }
    },
    [confirm, t, toast],
  );

  const send = useCallback<Send>(async (cmd, opts) => (await run([cmd], opts))?.[0] ?? null, [run]);

  return { send, run, busy };
}
