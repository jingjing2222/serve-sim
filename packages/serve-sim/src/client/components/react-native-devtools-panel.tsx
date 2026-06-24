import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Panel, PanelCloseButton, PanelHeader } from "../Panel";
import type { ReactNativeDevtoolsTarget } from "../utils/rn-devtools";

function ReactNativeTargetPicker({
  targets,
  selected,
  onSelectTarget,
  onRefresh,
}: {
  targets: ReactNativeDevtoolsTarget[];
  selected: ReactNativeDevtoolsTarget | null;
  onSelectTarget: (id: string) => void;
  onRefresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!containerRef.current) return;
      if (!containerRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const label = selected
    ? (selected.description || selected.appId || selected.title || "React Native").slice(0, 90)
    : "Select target";

  return (
    <div ref={containerRef} className="relative w-full min-w-0">
      <button
        type="button"
        onClick={() => {
          setOpen((wasOpen) => {
            if (!wasOpen) onRefresh();
            return !wasOpen;
          });
        }}
        className="w-full min-w-0 h-[26px] flex items-center justify-between gap-2 bg-panel text-white/90 border border-white/12 rounded-md text-[12px] px-2 cursor-pointer text-left"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="React Native target"
      >
        <span className="overflow-hidden text-ellipsis whitespace-nowrap min-w-0">{label}</span>
        <ChevronDown size={12} strokeWidth={2} />
      </button>
      {open && (
        <ul
          role="listbox"
          className="absolute top-[calc(100%+4px)] left-0 m-0 p-1 list-none bg-panel border border-white/12 rounded-lg shadow-[0_8px_24px_rgba(0,0,0,0.5)] min-w-[240px] max-w-[380px] max-h-[320px] overflow-y-auto z-50"
        >
          {targets.map((target) => {
            const isSelected = selected?.id === target.id;
            const title = (target.description || target.appId || target.title || "React Native").slice(0, 90);
            return (
              <li
                key={target.id}
                role="option"
                aria-selected={isSelected}
                tabIndex={0}
                onClick={() => {
                  onSelectTarget(target.id);
                  setOpen(false);
                }}
                className={`flex flex-col px-2 py-[4px] rounded text-[12px] leading-[1.35] text-white/85 cursor-pointer ${
                  isSelected ? "bg-white/[0.06]" : "hover:bg-[rgba(10,132,255,0.22)]"
                }`}
              >
                <span className="block overflow-hidden text-ellipsis whitespace-nowrap">{title}</span>
                <span className="block font-mono text-[10px] text-white/[0.42] overflow-hidden text-ellipsis whitespace-nowrap">
                  {target.deviceName || target.reactNative?.logicalDeviceId || target.id}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function ReactNativeDevtoolsPanel({
  open,
  onClose,
  targets,
  selectedTargetId,
  onSelectTarget,
  loading,
  error,
  onRefresh,
  openStackFrameEndpoint,
  width,
}: {
  open: boolean;
  onClose: () => void;
  targets: ReactNativeDevtoolsTarget[];
  selectedTargetId: string | null;
  onSelectTarget: (id: string) => void;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  openStackFrameEndpoint: string;
  width: number;
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const selected = selectedTargetId
    ? targets.find((target) => target.id === selectedTargetId) ?? null
    : null;

  useEffect(() => {
    if (!open || !selected) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as {
        source?: string;
        method?: string;
        args?: unknown[];
        payload?: unknown;
      };
      if (!data || data.source !== "serve-sim:rn-devtools" || data.method !== "openInNewTab") return;
      const url = Array.isArray(data.args) && typeof data.args[0] === "string" ? data.args[0] : null;
      if (!url) return;
      void fetch(openStackFrameEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      }).then(async (res) => {
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          throw new Error(text || `React Native editor jump failed with ${res.status}`);
        }
      }).catch((err) => {
        console.warn(err instanceof Error ? err.message : "React Native editor jump failed");
      });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [open, openStackFrameEndpoint, selected]);

  return (
    <Panel open={open} width={width}>
      <PanelHeader>
        {targets.length > 0 ? (
          <ReactNativeTargetPicker
            targets={targets}
            selected={selected}
            onSelectTarget={onSelectTarget}
            onRefresh={onRefresh}
          />
        ) : (
          <span className="text-[12px] text-white/[0.48] overflow-hidden text-ellipsis whitespace-nowrap">
            {loading ? "Looking for React Native targets..." : "No React Native DevTools targets"}
          </span>
        )}
        <PanelCloseButton
          onClick={onClose}
          ariaLabel="Close React Native DevTools"
          title="Close"
          iconSize={15}
        />
      </PanelHeader>

      <div className="flex-1 min-h-0 bg-white relative">
        {error ? (
          <div className="h-full flex items-center justify-center p-6 bg-panel-deep text-white/[0.58] text-center text-[13px]">{error}</div>
        ) : selected && open ? (
          <iframe
            ref={iframeRef}
            key={selected.id}
            src={selected.devtoolsFrontendUrl}
            title={`React Native DevTools - ${selected.description || selected.appId || selected.id}`}
            className="w-full h-full border-none block bg-white"
          />
        ) : (
          <div className="h-full flex items-center justify-center p-6 bg-panel-deep text-white/[0.58] text-center text-[13px]">
            {selected
              ? "DevTools paused - open the panel to reattach."
              : "Run a Hermes React Native app through Metro."}
          </div>
        )}
      </div>
    </Panel>
  );
}
