import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { motion } from "motion/react";
import {
  AlertTriangle,
  AudioLines,
  Brain,
  Check,
  Cpu,
  Download,
  FileText,
  FolderInput,
  FolderOpen,
  HardDrive,
  Loader2,
  Mic,
  Search,
  Sparkles,
  Users,
  Waves,
} from "lucide-react";
import { useState } from "react";
import { api, type SetupComponent } from "../../lib/api";
import { isDesktop } from "../../lib/env";
import { Button, Glass, Toggle, spring } from "../../components/ui";

const ICONS: Record<string, React.ReactNode> = {
  llm: <Brain size={17} />,
  whisper: <Mic size={17} />,
  pyannote: <Users size={17} />,
  emotion: <Waves size={17} />,
  sensevoice: <AudioLines size={17} />,
  embed: <Search size={17} />,
  rerank: <Sparkles size={17} />,
  docling: <FileText size={17} />,
  llama: <Cpu size={17} />,
  ffmpeg: <Download size={17} />,
};

/** First launch: download the AI models once (or import them), then everything runs offline. */
export function SetupScreen() {
  const qc = useQueryClient();
  const { data: s } = useQuery({
    queryKey: ["setup"],
    queryFn: api.setupStatus,
    refetchInterval: (q) => (q.state.data?.running ? 1000 : 4000),
  });
  const [importOpen, setImportOpen] = useState(false);
  const [path, setPath] = useState("");
  const [withData, setWithData] = useState(true);

  const start = useMutation({ mutationFn: api.setupStart, onSettled: () => qc.invalidateQueries({ queryKey: ["setup"] }) });
  const imp = useMutation({
    mutationFn: () => api.setupImport(path, withData),
    onSuccess: (r) => qc.setQueryData(["setup"], r.status),
  });

  const browse = async () => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const dir = await open({ directory: true, title: "Choose the folder that contains your models" });
    if (typeof dir === "string") setPath(dir);
  };

  if (!s) return null;
  const done = s.components.filter((c) => c.installed).length;
  const notEnough = s.free_gb < s.missing_gb + 2;

  return (
    // Scrolls when the window is shorter than the card; centered (my-auto) when there is room.
    <div className="scroll-y relative z-10 flex min-h-0 flex-1 flex-col items-center px-6 py-6">
      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="my-auto w-full max-w-[760px]">
        <Glass strong className="rounded-[28px] p-8">
          <div className="mb-6 flex items-start gap-4">
            <div className="grid size-14 shrink-0 place-items-center rounded-[18px] bg-accent text-white shadow-[0_12px_32px_-8px_var(--accent),inset_0_1px_0_rgb(255_255_255/0.35)]">
              <Sparkles size={26} />
            </div>
            <div>
              <h1 className="text-[1.7rem] font-bold tracking-[-0.025em]">Welcome to Research Assistant</h1>
              <p className="mt-1 text-muted">
                Everything runs on this computer. Before the first use, the app downloads its AI models once
                (about <b className="text-fg">{s.missing_gb.toFixed(1)} GB</b>). After that it works fully offline — your
                interviews and documents never leave this PC.
              </p>
            </div>
          </div>

          {/* machine check */}
          <div className="mb-5 grid grid-cols-2 gap-2.5">
            <Info icon={<Cpu size={16} />} label="Graphics card" value={s.gpu.cuda ? `${s.gpu.name} · ${s.gpu.vram_gb} GB` : s.gpu.name} ok={s.gpu.cuda} />
            <Info icon={<HardDrive size={16} />} label="Free disk space" value={`${s.free_gb} GB free · ${s.missing_gb.toFixed(1)} GB needed`} ok={!notEnough} />
          </div>

          {/* components */}
          <div className="mb-6 flex flex-col divide-y divide-[var(--hairline)] rounded-[18px] bg-[var(--hover)] px-4">
            {s.components.map((c) => (
              <Row key={c.id} c={c} active={s.current === c.id} />
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              size="lg"
              icon={s.running ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
              disabled={s.running || notEnough}
              onClick={() => start.mutate()}
            >
              {s.running ? `Installing… ${done}/${s.components.length}` : s.components.some((c) => c.error) ? "Retry" : `Download & install (${s.missing_gb.toFixed(1)} GB)`}
            </Button>
            <Button variant="ghost" icon={<FolderInput size={16} />} disabled={s.running} onClick={() => setImportOpen(!importOpen)}>
              I already have the models
            </Button>
            <span className="ml-auto text-[0.76rem] text-faint" title={s.home}>Stored in {s.home}</span>
          </div>
          {start.error && <p className="mt-3 text-sm text-[#ff453a]">{(start.error as Error).message}</p>}

          {importOpen && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} className="mt-5 overflow-hidden rounded-[18px] border border-hairline p-4">
              <p className="mb-2 text-[0.86rem] text-muted">
                Choose the folder that contains a <code>models</code> folder (for example an earlier Research Assistant folder), or the <code>models</code> folder itself.
                Files are linked, not copied, so it takes no extra space.
              </p>
              <div className="flex gap-2">
                <input value={path} onChange={(e) => setPath(e.target.value)} placeholder="C:\Users\…\Research-Assistant" className="input min-w-0 flex-1" />
                {isDesktop && (
                  <Button variant="glass" icon={<FolderOpen size={15} />} onClick={browse}>
                    Browse…
                  </Button>
                )}
                <Button variant="primary" disabled={!path.trim() || imp.isPending} onClick={() => imp.mutate()} icon={imp.isPending ? <Loader2 size={15} className="animate-spin" /> : <FolderInput size={15} />}>
                  Import
                </Button>
              </div>
              <label className="mt-3 flex items-center gap-3 text-[0.86rem]">
                <Toggle checked={withData} onChange={setWithData} />
                Also bring my projects (interviews, articles, chats) from that folder
              </label>
              {imp.isPending && (
                <p className="mt-2 flex items-center gap-2 text-[0.84rem] text-muted">
                  <Loader2 size={14} className="animate-spin" /> Linking the models… The first time, Windows may scan these large files, which can take a few minutes.
                </p>
              )}
              {imp.error && <p className="mt-2 text-sm text-[#ff453a]">{(imp.error as Error).message}</p>}
              {imp.data && (
                <p className="mt-2 text-sm text-[#30d158]">
                  Imported: {imp.data.imported.join(", ") || "nothing new"}
                  {imp.data.data ? " · your projects" : ""}. {imp.data.status.ready ? "" : "Download the rest with the button above."}
                </p>
              )}
            </motion.div>
          )}
        </Glass>
      </motion.div>
    </div>
  );
}

function Info({ icon, label, value, ok }: { icon: React.ReactNode; label: string; value: string; ok: boolean }) {
  return (
    <div className="flex items-center gap-3 rounded-[14px] bg-[var(--hover)] px-3.5 py-2.5">
      <span className={ok ? "text-[#30d158]" : "text-[#ff9f0a]"}>{icon}</span>
      <div className="min-w-0">
        <div className="text-[0.72rem] font-semibold uppercase tracking-wider text-faint">{label}</div>
        <div className="truncate text-[0.86rem]" title={value}>{value}</div>
      </div>
    </div>
  );
}

function Row({ c, active }: { c: SetupComponent; active: boolean }) {
  const pct = c.progress ? Math.round(c.progress.value * 100) : 0;
  return (
    <div className="flex items-center gap-3 py-2.5">
      <span className={clsx("grid size-8 shrink-0 place-items-center rounded-[10px]", c.installed ? "bg-[#30d158]/15 text-[#30d158]" : "bg-[color-mix(in_oklab,var(--accent)_14%,transparent)] text-accent")}>
        {c.installed ? <Check size={16} /> : ICONS[c.id]}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="text-[0.9rem] font-medium">{c.label}</span>
          <span className="truncate text-[0.76rem] text-faint">{c.description}</span>
        </div>
        {active && c.progress && (
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--hairline)]">
              <motion.div className="h-full rounded-full bg-accent" animate={{ width: `${pct}%` }} transition={{ duration: 0.5 }} />
            </div>
            <span className="w-[150px] shrink-0 truncate text-right text-[0.74rem] tabular-nums text-muted">{c.progress.detail}</span>
          </div>
        )}
        {c.error && (
          <div className="mt-1 flex items-center gap-1.5 text-[0.76rem] text-[#ff9f0a]" title={c.error}>
            <AlertTriangle size={12} /> <span className="truncate">{c.error}</span>
          </div>
        )}
      </div>
      <span className="shrink-0 text-[0.76rem] tabular-nums text-faint">
        {c.installed ? "Installed" : c.size_gb < 0.1 ? "< 0.1 GB" : `${c.size_gb} GB`}
      </span>
    </div>
  );
}
