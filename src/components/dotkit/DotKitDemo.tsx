/**
 * DotKitDemo — mounts one of the real dot.threads UI components (dummy data) inside a case study.
 *
 * The components come from the prebuilt DotKit bundle in /public/dotkit (React + D3, built for the DoorDash deck).
 *  - the React demos (webinfo / cataloguing / browsing / sharing / world / threads) each mount into their own Shadow DOM,
 *    so their Tailwind styles never touch the site (and the site's CSS never touches them).
 *  - "entering" is vanilla JS that styles itself with global `dk-*` / `dt-*` classes (entering.css + popup.css).
 *    Its script also (re)defines window.DotKit, so entering.js must load BEFORE dotkit.js (which merges into it).
 *
 * Usage (MDX):  <DotKitDemo demo="entering" height={460} client:visible />
 *
 * Skipped on touch / coarse-pointer devices (no right-click, no hover): the parent's GIF is the fallback there.
 */
import { useEffect, useRef, useState } from "react";

export type DotKitName = "entering" | "webinfo" | "cataloguing" | "browsing" | "sharing" | "world" | "threads";

interface Props {
    demo: DotKitName;
    /** Height of the frame in px. Width is the container's. */
    height?: number;
    /** Accessible label for the frame. */
    label?: string;
    /** A line shown over the frame until the visitor first interacts with it (e.g. "Right-click anywhere"). */
    hint?: string;
}

// Some demos were laid out for a different canvas than the slot they sit in: they render at (slot / k) and are scaled down by k.
// Same values as the deck (app.js LIVE_FIT) so text sizes match what was presented.
const FIT: Partial<Record<DotKitName, number>> = {
    world: 1.15,
    cataloguing: 0.88,
    webinfo: 0.88,
    browsing: 675 / 873,
};

const BASE = "/dotkit";
let booting: Promise<void> | null = null;

function addCss(href: string) {
    if (document.querySelector(`link[data-dotkit][href="${href}"]`)) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = href;
    l.dataset.dotkit = "";
    document.head.appendChild(l);
}

function addScript(src: string) {
    return new Promise<void>((resolve, reject) => {
        const s = document.createElement("script");
        s.src = src;
        s.async = false;
        s.onload = () => resolve();
        s.onerror = () => reject(new Error(`DotKit: failed to load ${src}`));
        document.head.appendChild(s);
    });
}

/** Loads the bundle once per page load, however many demos are on the page. */
function boot() {
    if (!booting) {
        addCss(`${BASE}/popup.css`);
        addCss(`${BASE}/entering.css`);
        booting = addScript(`${BASE}/entering.js`)
            .then(() => addScript(`${BASE}/dotkit.js`))
            .catch((e) => {
                booting = null; // allow a retry on the next mount
                throw e;
            });
    }
    return booting;
}

/** One mounted panel. Keyed by width, so a resize remounts it (DotKit lays out once, from the panel's pixel size). */
function Panel({ demo, width, height }: { demo: DotKitName; width: number; height: number }) {
    const el = useRef<HTMLDivElement>(null);
    const k = FIT[demo] ?? 1;

    useEffect(() => {
        const dk = (window as any).DotKit;
        if (el.current && dk) dk.mount(el.current);
    }, []);

    return (
        <div
            ref={el}
            className="live dk-panel"
            data-live={demo}
            data-extra="0"
            style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: Math.round(width / k),
                height: Math.round(height / k),
                transform: k === 1 ? undefined : `scale(${k})`,
                transformOrigin: "0 0",
                ["--dk-r" as any]: `${(10 / k).toFixed(2)}px`,
            }}
        />
    );
}

export default function DotKitDemo({ demo, height = 520, label, hint }: Props) {
    const frame = useRef<HTMLDivElement>(null);
    const [fine, setFine] = useState<boolean | null>(null); // null until we know
    const [ready, setReady] = useState(false);
    const [failed, setFailed] = useState(false);
    const [width, setWidth] = useState(0);
    const [touched, setTouched] = useState(false);

    // fine pointer + hover only: right-click and hover states are the point of these demos
    useEffect(() => {
        setFine(window.matchMedia("(hover: hover) and (pointer: fine)").matches);
    }, []);

    useEffect(() => {
        if (!fine) return;
        let alive = true;
        boot()
            .then(() => alive && setReady(true))
            .catch(() => alive && setFailed(true));
        return () => {
            alive = false;
        };
    }, [fine]);

    // track the frame's width (debounced) so the demo is re-laid-out after a window resize
    useEffect(() => {
        const node = frame.current;
        if (!node || !fine) return;
        setWidth(Math.round(node.clientWidth));
        let t: number | undefined;
        const ro = new ResizeObserver(() => {
            window.clearTimeout(t);
            t = window.setTimeout(() => {
                const w = Math.round(node.clientWidth);
                setWidth((prev) => (Math.abs(w - prev) > 24 ? w : prev));
            }, 250);
        });
        ro.observe(node);
        return () => {
            window.clearTimeout(t);
            ro.disconnect();
        };
    }, [fine]);

    if (fine === false) return null; // touch: the GIF next to this carries the interaction

    return (
        <div
            ref={frame}
            role="group"
            aria-label={label ?? `Interactive ${demo} demo`}
            data-lenis-prevent
            onContextMenuCapture={() => setTouched(true)}
            onPointerDownCapture={() => setTouched(true)}
            style={{
                position: "relative",
                width: "100%",
                height,
                overflow: "hidden",
                isolation: "isolate", // the popup uses z-index 2147483647: keep it inside this frame, under the site nav
                background: "#0a0a0a",
                border: "1px solid rgba(128,128,128,0.3)", // keeps the frame visible against a dark page
                borderRadius: 12,
                color: "#fff",
            }}
        >
            {ready && width > 0 && <Panel key={`${demo}-${width}`} demo={demo} width={width} height={height} />}
            {ready && hint && !touched && (
                <div
                    aria-hidden="true"
                    style={{
                        position: "absolute",
                        left: 0,
                        right: 0,
                        bottom: 16,
                        textAlign: "center",
                        pointerEvents: "none",
                        font: "500 12px/1 var(--font-sans, system-ui)",
                        letterSpacing: "0.06em",
                        textTransform: "uppercase",
                        color: "rgba(255,255,255,0.55)",
                    }}
                >
                    {hint}
                </div>
            )}
            {!ready && (
                <div
                    style={{
                        position: "absolute",
                        inset: 0,
                        display: "grid",
                        placeItems: "center",
                        font: "500 12px/1 var(--font-sans, system-ui)",
                        letterSpacing: "0.06em",
                        textTransform: "uppercase",
                        opacity: 0.45,
                    }}
                >
                    {failed ? "Couldn't load the live demo" : "Loading live UI…"}
                </div>
            )}
        </div>
    );
}
