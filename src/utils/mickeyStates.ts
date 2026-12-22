// <mickey-states>: Mickey's status mark (my voice-typing app) playing all of its states on a loop. Used by the craft card and its popup.
// Ported from pixel-mic/tools/ui-preview/src/MotionLab.tsx: one set of shapes; every state is a target vector that springs glide toward.
// The mark lives on a 36 x 20 canvas (content 0..34): three dots and a cursor bar.
type Rgb = [number, number, number];
const SLATE: Rgb = [90, 98, 112], GRAY: Rgb = [191, 191, 191], WHITE: Rgb = [255, 255, 255];
const GREEN: Rgb = [66, 189, 73], AMBER: Rgb = [224, 159, 62], IDLE: Rgb = [104, 112, 123], DIM: Rgb = [110, 116, 126];

// the vector, flat: 0 dot x(3), 3 dot r(3), 6 dot opacity(3), 9 dot colour(9), 18 bar x, y, w, h, opacity, 23 bar colour(3), 26 ring, 27 bend, 28 tick, 29 dot lift(3), 32 dot stretch(3)
const DX = 0, DR = 3, DOP = 6, DC = 9, BX = 18, BY = 19, BW = 20, BH = 21, BOP = 22, BC = 23, RING = 26, THETA = 27, DONE = 28, DY = 29, DST = 32;
const logo = (o: { dop?: number; dc?: Rgb; bop?: number; bh?: number; bc?: Rgb } = {}): number[] => [
	4, 14.5, 25, 4, 4, 4, o.dop ?? 1, o.dop ?? 1, o.dop ?? 1, ...(o.dc ? [...o.dc, ...o.dc, ...o.dc] : [...SLATE, ...GRAY, ...WHITE]),
	32.75, 10, 2.5, o.bh ?? 20, o.bop ?? 1, ...(o.bc ?? GREEN), 0, 0, 0, 0, 0, 0, 0, 0, 0,
];

type State = { id: string; say: string; for: number; v: number[] };
const STATES: State[] = [
	{ id: "off", say: "not connected", for: 1.8, v: logo({ dop: 0.3, dc: DIM, bop: 0.3, bh: 10, bc: DIM }) },
	{ id: "connecting", say: "looking for your phone", for: 2.4, v: logo({ bh: 14 }) },
	{ id: "idle", say: "connected, nowhere to type", for: 1.8, v: logo({ bc: IDLE }) },
	{ id: "ready", say: "ready when you are", for: 2.2, v: logo() },
	{ id: "listening", say: "listening", for: 3.4, v: logo() },
	{ id: "finishing", say: "tidying it up", for: 3.8, v: logo() },
	{ id: "attention", say: "uh oh, needs you", for: 2.4, v: logo({ dop: 0.55, bc: AMBER }) },
];
const PASTED_AT = 1.5;   // seconds into "finishing" that the text lands (the loader then runs into the tick)

// the ring and the tick: the loader is a "snake" as long as the tick, so it runs round the ring, carries on into the tick and lies along it
const RF = 5.7, TA = [RF * Math.cos(Math.PI - 0.1), RF * Math.sin(Math.PI - 0.1)], TB = [TA[0] + 3.4, TA[1] + 3.4], TC = [TB[0] + 6.8, TB[1] - 6.8];
const L1 = Math.hypot(TB[0] - TA[0], TB[1] - TA[1]), L2 = Math.hypot(TC[0] - TB[0], TC[1] - TB[1]), SF = L1 + L2;
const A0 = 3 * Math.PI - 0.1, RING_LEN = 2 * Math.PI * RF;
function pathPoint(sp: number): [number, number] {
	if (sp <= RING_LEN) { const a = A0 - sp / RF; return [RF * Math.cos(a), RF * Math.sin(a)]; }
	const m = Math.min(SF, sp - RING_LEN), [p, q, k] = m <= L1 ? [TA, TB, m / L1] : [TB, TC, (m - L1) / L2];
	return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
}
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const ease = (z: number) => { const c = clamp(z); return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2; };
const rgb = (x: number[], i: number) => `rgb(${x.slice(i, i + 3).map((n) => Math.max(0, Math.min(255, Math.round(n)))).join(",")})`;

class MickeyStates extends HTMLElement {
	private raf = 0;
	private seen?: IntersectionObserver;

	connectedCallback() {
		this.innerHTML = `<svg viewBox="0 0 120 90" role="img" aria-label="Mickey's status icon moving through its states">
			<g style="filter: drop-shadow(0 2px 4px rgba(0,0,0,0.25))"><rect class="pill" data-out="0" fill="#242424"/></g>
			<rect class="pill" data-out="-2" fill="none" stroke="#2e2e2e" stroke-width="2.4" style="filter: blur(0.9px)"/>
			<rect class="pill" data-out="-0.4" fill="none" stroke="#4a4a4a" stroke-width="0.8"/>
			<g class="mark"><circle cy="10" r="5.7" fill="none" stroke="rgb(66,189,73)" stroke-width="2.6"/><rect/><rect/><rect/><path fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>
			<text x="60" y="76" text-anchor="middle" fill="#8b9099" style="font: 400 5.6px 'Google Sans', sans-serif"></text></svg>`;
		const pills = Array.from(this.querySelectorAll<SVGRectElement>("rect.pill")), mark = this.querySelector(".mark")!, ring = mark.querySelector("circle")!;
		const dots = Array.from(mark.querySelectorAll("rect")), bar = mark.querySelector("path")!, say = this.querySelector("text")!;
		const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

		const x = STATES[3].v.slice(), v = x.map(() => 0);
		let at = still ? 3 : 0, since = 0, last = 0, clock = 0, width = 69.4;

		const frame = (dt: number) => {
			clock += dt; since += dt;
			if (!still && since > STATES[at].for) { at = (at + 1) % STATES.length; since = 0; }
			const s = STATES[at], t = clock, target = s.v.slice();
			if (s.id === "listening") {   // the dots become pills that wave like a level meter
				const level = 0.5 + 0.5 * Math.sin(t * 3.1) * Math.sin(t * 1.3 + 1);
				for (let i = 0; i < 3; i++) target[DST + i] = 1 + Math.min(1, level) * (4 + 10 * (0.5 + 0.5 * Math.sin(t * 8 - i * 1.2)));
			}
			if (s.id === "connecting") for (let i = 0; i < 3; i++) { target[DOP + i] = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * 4 - i * 0.9)); target[DY + i] = -Math.abs(Math.sin(t * 3.6 - i * 0.9)) * 3; }
			const blinks = s.id === "ready" || s.id === "connecting" || s.id === "listening";
			if (blinks && !still) { const ph = (t % 1.06) / 1.06, e = 0.06; target[BOP] = ph < e ? ph / e : ph < 0.5 ? 1 : ph < 0.5 + e ? 1 - (ph - 0.5) / e : 0; }

			const k = 14 * 14, c = 2 * 14 * (1 - 0.35 * 0.7), h = dt / 2;   // the lab's speed 14, bounce 0.35
			for (let n = 0; n < 2; n++) for (let i = 0; i < x.length; i++) { v[i] += (k * (target[i] - x[i]) - c * v[i]) * h; x[i] += v[i] * h; }
			if (blinks) { x[BOP] = target[BOP]; v[BOP] = 0; }   // the caret stays crisp

			let spin = 0, snake: number | null = null;
			if (s.id === "finishing") {   // timed, not sprung: dots backspace into the bar, the bar bends into a donut, spins, then runs into the tick
				const T = 0.7, MORPH = 0.6, raw = since, tm = raw < MORPH ? (raw / MORPH) * T : T + (raw - MORPH), L = logo(), p = ease(tm / T);
				for (let i = 0; i < 3; i++) {
					const d = ease((tm - (2 - i) * 0.1) / 0.35);
					x[DX + i] = L[DX + i] + (32.75 - L[DX + i]) * d; x[DR + i] = 4 * (1 - d * d); x[DOP + i] = 1; x[DST + i] *= 0.7;
					v[DX + i] = v[DR + i] = v[DOP + i] = v[DST + i] = 0;
				}
				x[BW] = 2.5 + 0.1 * p; x[RING] = p; x[THETA] = p; x[DONE] = 0;
				const spinU = (z: number) => (z < T ? (420 * z * z) / (2 * T) : 420 * (z - T / 2)) * (Math.PI / 180);
				if (raw > PASTED_AT) {
					const tD = T + (PASTED_AT - MORPH), sD = RF * (A0 + SF / RF / 2) + RF * spinU(tD), n = Math.floor(sD / RING_LEN), end = (n + 1) * RING_LEN + SF;
					const head = Math.min(end, sD + RF * (420 * Math.PI / 180) * (tm - tD));
					snake = head - n * RING_LEN; x[DONE] = clamp((head - sD) / (end - sD));
				}
				for (const i of [BW, RING, THETA, DONE]) v[i] = 0;
				const a = 420 * MORPH - 147, b = 294 - 420 * MORPH, u = raw / MORPH;
				spin = (raw < MORPH ? a * u * u + b * u : 420 * (tm - T / 2)) % 360;
			}
			const shake = s.id === "attention" ? 1.2 * Math.sin((since % 2.6) * 38) * Math.exp(-(since % 2.6) * 3) : 0;

			// draw: the pill (it shrinks to a circle while finishing), the mark, the line of text
			width += ((s.id === "finishing" ? 38 : 69.4) - width) * (1 - Math.exp(-dt / 0.14));
			for (const p of pills) {   // the capsule's layers: each sits a little outside (+) or inside (-) its 38-high shape
				const o = Number(p.dataset.out), h = 38 + o * 2;
				p.setAttribute("x", String(60 - width / 2 - o)); p.setAttribute("y", String(21 - o)); p.setAttribute("width", String(width + o * 2)); p.setAttribute("height", String(h)); p.setAttribute("rx", String(h / 2));
			}
			mark.setAttribute("transform", `translate(${41.3 + shake} 29) scale(1.1)`);
			const bend = clamp(x[THETA]), psi = (-spin * Math.PI) / 180 * bend, w = Math.max(0.01, x[BW]), S0 = Math.max(0.01, Math.max(0.01, x[BH]) - w);
			const cx = x[BX] - RF + (17 - (x[BX] - RF)) * bend, pts: string[] = [];
			for (let i = 0; i <= 32; i++) {   // the bar is one line: each point moves from its place on the line to its place on the ring
				const u = i / 32 - 0.5;
				if (snake !== null) { const [px, py] = pathPoint(snake - (i / 32) * SF); pts.push(`${(cx + px).toFixed(2)} ${(x[BY] + py).toFixed(2)}`); continue; }
				const aL = Math.atan2(u * S0, RF), rL = Math.hypot(RF, u * S0), ang = aL + ((u * SF) / RF - aL) * bend + psi, rad = rL + (RF - rL) * bend;
				pts.push(`${(cx + rad * Math.cos(ang)).toFixed(2)} ${(x[BY] + rad * Math.sin(ang)).toFixed(2)}`);
			}
			bar.setAttribute("d", "M " + pts.join(" L ")); bar.setAttribute("stroke", rgb(x, BC)); bar.setAttribute("stroke-width", String(w)); bar.setAttribute("opacity", String(clamp(x[BOP])));
			ring.setAttribute("cx", String(cx)); ring.setAttribute("stroke-opacity", String(0.22 * clamp(x[RING]) * (1 - clamp(x[DONE]))));
			dots.forEach((el, i) => {
				const r = Math.max(0, x[DR + i]), stretch = Math.max(0, x[DST + i]);
				el.setAttribute("x", String(x[DX + i] - r)); el.setAttribute("y", String(10 + x[DY + i] - r - x[DST + i] / 2));
				el.setAttribute("width", String(r * 2)); el.setAttribute("height", String(r * 2 + stretch)); el.setAttribute("rx", String(r));
				el.setAttribute("fill", rgb(x, DC + i * 3)); el.setAttribute("opacity", String(clamp(x[DOP + i])));
			});
			const line = s.id === "finishing" && since > PASTED_AT ? "done!" : s.say;
			if (say.textContent !== line) say.textContent = line;
		};

		const tick = (now: number) => { frame(Math.min(0.033, last ? (now - last) / 1000 : 0.016)); last = now; if (!still) this.raf = requestAnimationFrame(tick); };
		frame(0.016);
		if (still) return;
		// only animates while it is on screen
		this.seen = new IntersectionObserver(([e]) => { cancelAnimationFrame(this.raf); last = 0; if (e.isIntersecting) this.raf = requestAnimationFrame(tick); });
		this.seen.observe(this);
	}

	disconnectedCallback() { cancelAnimationFrame(this.raf); this.seen?.disconnect(); }
}
if (!customElements.get("mickey-states")) customElements.define("mickey-states", MickeyStates);
