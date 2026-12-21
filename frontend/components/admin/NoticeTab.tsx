"use client";

import { useState } from "react";
import { toast } from "sonner";
import { api, type NoticeTone, type SiteNotice } from "@/lib/api";
import { NoticeBar, publishNotice } from "@/components/SiteNotice";
import { formatDateTime } from "@/lib/format";
import { ErrorNote, Panel, StatusDot, useAdminLoad } from "./ui";

const MAX = 280;

const tones: { id: NoticeTone; label: string }[] = [
  { id: "info", label: "Info" },
  { id: "warning", label: "Warning" },
  { id: "outage", label: "Outage" },
];

export function NoticeTab() {
  const { data, setData, error } = useAdminLoad((s) => api.admin.notice(s));
  if (!data) return error ? <ErrorNote message={error} /> : <div className="skeleton h-72 rounded-md" />;
  return <NoticeForm saved={data} onSaved={setData} />;
}

function NoticeForm({ saved, onSaved }: { saved: SiteNotice; onSaved: (n: SiteNotice) => void }) {
  const [message, setMessage] = useState(saved.message);
  const [tone, setTone] = useState<NoticeTone>(saved.tone);
  const [busy, setBusy] = useState(false);
  const text = message.trim();
  const dirty = text !== saved.message || tone !== saved.tone;

  const save = async (active: boolean) => {
    setBusy(true);
    try {
      const next = await api.admin.saveNotice({ message: text, tone, active });
      setMessage(next.message);
      onSaved(next);
      publishNotice(next);
      toast.success(next.active ? "Message is showing on the site" : "Message is hidden");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      title="Site message"
      action={<StatusDot tone={saved.active ? "good" : "idle"} label={saved.active ? "Showing" : "Hidden"} />}
    >
      <div className="space-y-5 p-5">
        <div>
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <label htmlFor="notice-message" className="text-sm font-medium text-ink">
              Message at the top of the site
            </label>
            <span className="text-xs tabular-nums text-muted">
              {message.length}/{MAX}
            </span>
          </div>
          <textarea
            id="notice-message"
            className="input !h-auto py-2.5"
            rows={3}
            maxLength={MAX}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </div>

        <fieldset>
          <legend className="mb-2 text-sm font-medium text-ink">Type</legend>
          <div className="flex flex-wrap gap-1.5">
            {tones.map((t) => (
              <button key={t.id} type="button" className="chip" aria-pressed={tone === t.id} onClick={() => setTone(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
        </fieldset>

        {text ? (
          <div>
            <p className="mb-2 text-sm font-medium text-ink">Preview</p>
            <div className="overflow-hidden rounded-md border border-line">
              <NoticeBar message={text} tone={tone} />
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !text || (saved.active && !dirty)}
            onClick={() => void save(true)}
          >
            {saved.active ? "Save changes" : "Show on site"}
          </button>
          {saved.active ? (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void save(false)}>
              Hide message
            </button>
          ) : (
            <button type="button" className="btn btn-secondary" disabled={busy || !dirty} onClick={() => void save(false)}>
              Save draft
            </button>
          )}
          {saved.updated_at ? (
            <p className="text-xs text-muted sm:ml-auto">Last changed {formatDateTime(saved.updated_at)}</p>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}
