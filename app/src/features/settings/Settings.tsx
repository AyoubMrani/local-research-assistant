import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Check, Cpu, Globe, Monitor, Moon, Sun, TriangleAlert } from "lucide-react";
import { type ReactNode, useState } from "react";
import { api } from "../../lib/api";
import { isDesktop } from "../../lib/env";
import { ACCENTS, type Accent, useNav, useSettings } from "../../lib/store";
import { Button, Modal, Segmented, Slider, Toggle } from "../../components/ui";

export function SettingsModal() {
  const { settingsOpen, setSettingsOpen, status } = useNav();
  const s = useSettings();

  return (
    <Modal open={settingsOpen} onClose={() => setSettingsOpen(false)} title="Settings" width={560}>
      <Section title="Appearance">
        <Row label="Theme">
          <Segmented
            layoutId="theme-seg"
            size="sm"
            value={s.theme}
            onChange={(theme) => s.set({ theme })}
            options={[
              { value: "light", label: <><Sun size={14} /> Light</> },
              { value: "dark", label: <><Moon size={14} /> Dark</> },
              { value: "auto", label: <><Monitor size={14} /> Auto</> },
            ]}
          />
        </Row>
        <Row label="Accent color">
          <div className="flex gap-2">
            {(Object.keys(ACCENTS) as Accent[]).map((c) => (
              <button
                key={c}
                onClick={() => s.set({ accent: c })}
                title={c}
                className={clsx("press grid size-7 place-items-center rounded-full shadow-[inset_0_1px_0_rgb(255_255_255/0.35)]", s.accent === c && "scale-110")}
                style={{ background: ACCENTS[c], boxShadow: s.accent === c ? `0 0 0 2px var(--bg), 0 0 0 4px ${ACCENTS[c]}` : undefined }}
              >
                {s.accent === c && <Check size={14} className="text-white" />}
              </button>
            ))}
          </div>
        </Row>
        <Stack label="Glass intensity" hint="How strongly panels blur what's behind them">
          <Slider value={s.glass} min={0} max={1.5} onChange={(glass) => s.set({ glass })} leftLabel="Clear" rightLabel="Frosted" />
        </Stack>
        <Stack label="Panel transparency" hint="Far left: fully opaque panels (no blur, lightest on the laptop's display chip). Middle: normal glass.">
          <Slider value={s.transparency} min={0} max={1} step={0.01} onChange={(transparency) => s.set({ transparency })} leftLabel="Solid" rightLabel="See-through" />
        </Stack>
        <Stack label="Background" hint="Color and motion of the backdrop">
          <Slider value={s.vivid} onChange={(vivid) => s.set({ vivid })} leftLabel="Calm" rightLabel="Vivid" />
        </Stack>
        <Stack label="Text size">
          <Slider value={s.fontScale} min={0.88} max={1.2} step={0.01} onChange={(fontScale) => s.set({ fontScale })} leftLabel={<span className="text-xs">A</span>} rightLabel={<span className="text-lg">A</span>} />
        </Stack>
        <Row label="Reduce transparency" hint="Solid panels — lighter on the GPU and battery">
          <Toggle checked={s.reduceTransparency} onChange={(v) => s.set({ reduceTransparency: v })} />
        </Row>
        {isDesktop && (
          <Row label="Window glass (Mica)" hint="See your desktop softly through the window — Windows 11 material">
            <Toggle checked={s.windowGlass} onChange={(v) => s.set({ windowGlass: v })} />
          </Row>
        )}
        <Row label="Reduce motion">
          <Toggle checked={s.reduceMotion} onChange={(v) => s.set({ reduceMotion: v })} />
        </Row>
      </Section>

      <Section title="Local AI">
        <Row label="Running on" hint={status?.gpu_cuda ? "The AI runs on your NVIDIA GPU (CUDA)" : "No CUDA GPU detected — the AI runs on the CPU, which is much slower"}>
          <span className={clsx("flex items-center gap-1.5 text-sm font-medium", status?.gpu_cuda ? "text-[#30d158]" : "text-[#ff9f0a]")}>
            {status?.gpu_cuda ? <Cpu size={14} /> : <TriangleAlert size={14} />}
            {status?.gpu_name ?? "…"}
          </span>
        </Row>
        <Row label="Language model" hint="Qwen3.5 9B (abliterated) · Q4_K_M · llama.cpp">
          <span className="text-sm text-muted">{status?.llm === "ready" ? "Running" : status?.llm === "starting" ? "Starting…" : "Idle"}</span>
        </Row>
        <Row label="Graphics memory in use">
          <span className="text-sm tabular-nums text-muted">
            {status && status.vram_mb > 0
              ? `${(status.vram_mb / 1024).toFixed(1)}${status.gpu_total_mb ? ` / ${(status.gpu_total_mb / 1024).toFixed(0)}` : ""} GB`
              : "—"}
          </span>
        </Row>
      </Section>

      <Section title="Web search">
        <WebSearchSettings />
      </Section>

      <div className="flex justify-end pt-2">
        <Button variant="ghost" size="sm" onClick={s.reset}>Reset appearance</Button>
      </div>
    </Modal>
  );
}

/** Optional API key for the assistant's "Web" toggle. Keyless (DuckDuckGo) works without this;
 *  a free Tavily/Brave key makes results reliable. The key is stored locally by the engine. */
function WebSearchSettings() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["websearch"], queryFn: () => api.webSearch() });
  const [provider, setProvider] = useState<"tavily" | "brave">("tavily");
  const [key, setKey] = useState("");
  const done = () => qc.invalidateQueries({ queryKey: ["websearch"] });
  const save = useMutation({ mutationFn: () => api.setWebSearchKey({ provider, key: key.trim() }), onSuccess: () => { setKey(""); done(); } });
  const clear = useMutation({ mutationFn: () => api.clearWebSearchKey(), onSuccess: done });

  return (
    <>
      <Row
        label="Results source"
        hint={data?.configured
          ? `Using your ${data.provider === "brave" ? "Brave" : "Tavily"} API key — searches the general web.`
          : "Keyless — searches open research databases (papers & documents), no setup. Add a free key below to also search the general web."}
      >
        <span className={clsx("flex items-center gap-1.5 text-sm font-medium", data?.configured ? "text-[#30d158]" : "text-muted")}>
          <Globe size={14} />
          {data?.configured ? (data.provider === "brave" ? "Brave" : "Tavily") : "Research databases"}
        </span>
      </Row>
      {data?.configured ? (
        <Row label="API key" hint="A key is saved on this computer.">
          <Button variant="ghost" size="sm" onClick={() => clear.mutate()} disabled={clear.isPending}>Remove key</Button>
        </Row>
      ) : (
        <Stack label="Add a free API key (optional)" hint="Create a free key at tavily.com or brave.com/search/api, then paste it here.">
          <div className="flex items-center gap-2">
            <Segmented
              layoutId="websearch-provider"
              size="sm"
              value={provider}
              onChange={(p) => setProvider(p as "tavily" | "brave")}
              options={[{ value: "tavily", label: "Tavily" }, { value: "brave", label: "Brave" }]}
            />
            <input
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="Paste API key"
              className="h-9 min-w-0 flex-1 rounded-full border border-hairline bg-[var(--bg)] px-3 text-sm outline-none focus:border-accent"
            />
            <Button size="sm" onClick={() => save.mutate()} disabled={!key.trim() || save.isPending}>Save</Button>
          </div>
          {save.isError && <p className="mt-1.5 text-[0.78rem] text-[#ff453a]">Couldn't save the key. Check it and try again.</p>}
        </Stack>
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-5">
      <h3 className="mb-2 text-[0.72rem] font-semibold uppercase tracking-wider text-faint">{title}</h3>
      <div className="flex flex-col divide-y divide-[var(--hairline)] rounded-[var(--radius-lg)] bg-[var(--hover)] px-4">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div>
        <div className="text-[0.92rem]">{label}</div>
        {hint && <div className="text-[0.78rem] text-faint">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

function Stack({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="py-3">
      <div className="mb-1.5">
        <div className="text-[0.92rem]">{label}</div>
        {hint && <div className="text-[0.78rem] text-faint">{hint}</div>}
      </div>
      {children}
    </div>
  );
}
