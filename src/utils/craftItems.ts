// The craft cards: every image in src/assets/projects/craft/, with the metadata below. Used by the craft page and by the per-card share pages (/craft/<id>).
// Every image dropped into src/assets/projects/craft/ shows up automatically.
const files = import.meta.glob<ImageMetadata>(
	"../assets/projects/craft/*.{png,jpg,jpeg,gif}",
	{ eager: true, import: "default" },
);

// Optional per-file overrides, keyed by filename (without folder).
// Anything not listed falls back to a title derived from the filename.
type Meta = { popupClip?: number; cardGif?: string; og?: string; cardCrop?: [number, number, number, number]; cardClip?: number; videos?: string[]; labels?: string[]; link?: string; id?: string; title?: string; description?: string; tags?: string[]; year?: number };
// Edited in /debug/craft-years and cleaned up. `year` orders the page (newest first) and shows on each card.
const meta: Record<string, Meta> = {
	"3.png": { id: "community-center-01", title: "Community Center - 01", year: 2021, tags: ["Form", "Illustrations"], description: "Early attempts at designing for human-to-human interaction." },
	"ground.jpg": { id: "community-center-02", title: "Community Center - 02", year: 2021, tags: ["Form", "Illustrations"], description: "Early attempts at designing for human-to-human interaction." },
	"is0nometric.png": { id: "community-center-03", title: "Community Center - 03", year: 2021, tags: ["Form", "Illustrations"], description: "Early attempts at designing for human-to-human interaction." },
	"aco.png": { id: "transit-center-01", title: "Transit Center - 01", year: 2021, tags: ["Form", "Illustrations"] },
	"para.effectsResult.png": { id: "transit-center-02", title: "Transit Center - 02", year: 2021, tags: ["Form", "Illustrations"] },
	"Aindhri_Axo.gif": { id: "studio-x", title: "Studio X", year: 2025, tags: ["Motion", "Visual Design", "Form", "Brand"], description: "A motion graphic for an architecture client, designed for their banquet space." },
	"campus-identity.png": { id: "amara-raja-02", title: "Amara Raja - 02", year: 2024, tags: ["Brand", "Visual Design", "Illustrations", "Form"], description: "A comprehensive campus branding and wayfinding package for Amara Raja Batteries." },
	"report.gif": { id: "amara-raja-01", title: "Amara Raja - 01", year: 2024, tags: ["Brand", "Visual Design", "Illustrations"], description: "A comprehensive campus study and design report on improving the industrial worker experience for Amara Raja Batteries." },
	"chair-cat-960w-BdX7cR8e.jpg": { id: "bnch", title: "Bnch", year: 2023, tags: ["Form", "Brand"], description: "A folded-sheet furniture build, from prototyping to marketing. © Studio Chintala" },
	"chair-orange-960w-BllAGVGN.jpg": { id: "sit-01", title: "Sit - 01", year: 2023, tags: ["Form", "Brand"], description: "A folded-sheet furniture build, from prototyping to marketing. © Studio Chintala" },
	"chair-red-person-960w-5xFrRYWo.jpg": { id: "sit-02", title: "Sit - 02", year: 2023, tags: ["Form", "Brand"], description: "A folded-sheet furniture build, from prototyping to marketing. © Studio Chintala" },
	"chair-plan-elevation-DoUaONU6.png": { id: "sit-03", title: "Sit - 03", year: 2023, tags: ["Form", "Illustrations"], description: "A technical drawing for the prototyping of a folded-sheet furniture build. © Studio Chintala" },
	"connections_2.gif": { id: "connections", title: "Connections", year: 2024, tags: ["Motion", "Brand", "Visual Design"], description: "A motion graphic designed as part of the marketing for “get-listed”, a company I co-founded." },
	"cursor.gif": { id: "cursor", title: "Cursor", year: 2024, tags: ["Motion", "Brand", "Visual Design"], description: "Visual identity for “get-listed”, a company I co-founded." },
	"krishnapatnam9_.jpg": { id: "krishnapatnam", title: "Krishnapatnam", year: 2024, tags: ["Brand", "Illustrations"], description: "An illustration designed as part of the marketing for “get-listed”, a company I co-founded." },
	"cover.png": { id: "unschool-04", title: "Unschool - 04", year: 2020, tags: ["Form"], description: "A conceptual, ever-changing kindergarten that complements a novel collaborative curriculum." },
	"Image7.png": { id: "unschool-01", title: "Unschool - 01", year: 2020, tags: ["Form", "Visual Design"], description: "A conceptual, ever-changing kindergarten that complements a novel collaborative curriculum." },
	"Image10_0.jpg": { id: "unschool-02", title: "Unschool - 02", year: 2020, tags: ["Form", "Visual Design"], description: "A conceptual, ever-changing kindergarten that complements a novel collaborative curriculum." },
	"icon.jpg.png": { id: "unschool-03", title: "Unschool - 03", year: 2020, tags: ["Form", "Illustrations"], description: "A conceptual, ever-changing kindergarten that complements a novel collaborative curriculum." },
	"hero-musibuddy.gif": {
		// the card plays these clips one after another, on a loop (the black frame around them is cropped off). The gif is only the fallback source.
		videos: ["1.47pm", "1.50pm", "2.32pm", "4.47pm", "partytime-off", "partytime-on"].map((n) => `/assets/projects/musibuddy/${n}.mp4`),
		labels: ["1.47 PM", "1.50 PM", "2.32 PM", "4.47 PM", "Party Off", "Party On"],   // the popup's tab switcher
		og: "public/assets/projects/musibuddy/og-party-on.jpg",   // the shared link's preview: the same crop the card shows, from the Party On clip
		cardGif: "/assets/projects/musibuddy/party-on-crop.gif",   // the card shows this cropped gif (the popup still plays the video clips, with sound)
		cardCrop: [488, 38, 726, 644],   // the card shows only this part of the Party On clip: x, y, width, height in its 1280 x 720 frame (from where the picture starts, so the empty white on the left and the black frame are gone)
		popupClip: 3,   // the popup opens on 4.47 PM
		cardClip: 5,   // the grid card only plays the last clip (Party On), looped; the popup plays all of them, with sound
		link: "/works/musibuddy", id: "musi-buddy", title: "MusiBuddy - 01", year: 2025, tags: ["Motion", "Interaction", "Form"],
		description: "An interactive speaker that reads the room to set the mood, from a focused afternoon to the party at night.",
	},
	"ILLINAX SECTION.png": { id: "a-third-space-01", title: "A Third Space - 01", year: 2023, tags: ["Form", "Illustrations", "Visual Design"], description: "A sectional drawing of a concept public space, for my undergraduate thesis." },
	"position 1.png": { id: "a-third-space-03", title: "A Third Space - 03", year: 2023, tags: ["Illustrations"], description: "A study of Indian public space, for my undergraduate thesis." },
	"provocation_site 1.jpg": { id: "a-third-space-04", title: "A Third Space - 04", year: 2023, tags: ["Illustrations"], description: "A study of Indian public space, for my undergraduate thesis." },
	"map-wall.png": { id: "map-wall", title: "Map Wall", year: 2023, tags: ["Form", "Illustrations", "Brand", "Visual Design"], description: "An 8' × 4' experiential map wall designed for the Shell India office cafeteria." },
	"shell-signage.png": { id: "shell-signage", title: "Shell Signage", year: 2023, tags: ["Brand", "Visual Design", "Illustrations"], description: "A comprehensive office wayfinding package designed for the Shell India office cafeteria." },
	"notionify.gif": { link: "https://notion-nify.vercel.app/", id: "notionify", title: "Notionify", year: 2026, tags: ["AI", "Dev"], description: "Paste in gibberish and convert it into a Notion database." },
	// MusiBuddy - 02: the hero gif cropped around the speaker (musibuddy-02-crop.gif)
	"musibuddy-02-crop.gif": { link: "/works/musibuddy", id: "musi-buddy-02", title: "MusiBuddy - 02", year: 2025, tags: ["Motion", "Interaction", "Visual Design"], description: "Branding for an interactive speaker project." },
	"tower-1.gif": { id: "neopolis", title: "Neopolis", year: 2023, tags: ["Motion", "Illustrations"], description: "Podium programming diagrams for a high-rise residential tower." },
};
// Marked "delete this" in the table: kept out of the page (the image files are still in src/assets/projects/craft/).
const hidden = new Set(["EV4.png", "sda.png", "pedestrian a.png", "tower-2.gif"]);   // (the last two: Neopolis - 01 and - 02)

const titleFromFile = (name: string) =>
	name
		.replace(/\.[^.]+$/, "")
		.replace(/\.[^.]+$/, "") // icon.jpg.png
		.replace(/-[A-Za-z0-9_-]{8}$/, "") // vite hash suffixes
		.replace(/-\d+w$/, "")
		.replace(/[_-]+/g, " ")
		.trim();

// Tag colors (solid, same in light/dark). Unknown tags fall back to neutral.
const tagColors: Record<string, string> = {
	AI: "#42A05A",
	Brand: "#F97F1A",
	Form: "#F1EA92",
	Dev: "#5B9BD9",
	Interaction: "#C3BBBA",
	Motion: "#9ECBC0",
	"Visual Design": "#F0CD5B",
	Illustrations: "#C9A7DD",
};
// The filter panel always shows these, in this order.
const allTags = Object.keys(tagColors);
const tagColor = (t: string) => tagColors[t] ?? "#D9D6CF";

// the Ghost card has no image file: it counts as the newest year
const groupYear = 2026;
// these cards lead the page (after the Ghost card), in this order; everything else follows by year, then by the number on the title
const pinned = ["musi-buddy", "musi-buddy-02", "notionify", "studio-x"];
const pinRank = (id: string) => (pinned.includes(id) ? pinned.indexOf(id) : pinned.length);
const titleNo = (t: string) => Number(t.match(/(\d+)\s*$/)?.[1] ?? 0);

// every image, plus one more entry for each "file#name" key of meta (the same image under another card)
const entries = Object.entries(files).flatMap(([path, image]) => {
	const f = path.split("/").pop() as string;
	return [[path, image], ...Object.keys(meta).filter((k) => k.startsWith(f + "#")).map((k) => [path.replace(f, k), image] as const)] as [string, ImageMetadata][];
});

const items = entries
	.filter(([path]) => !hidden.has(path.split("/").pop() as string))
	.map(([path, image]) => {
		const file = path.split("/").pop() as string;
		const ext = (file.split("#")[0].split(".").pop() || "").toLowerCase();
		const m = meta[file] ?? {};
		return {
			file,
			image,
			isGif: ext === "gif",
			videos: m.videos ?? [],
			cardClip: m.cardClip ?? 0,
			cardCrop: m.cardCrop ?? null,
			cardGif: m.cardGif ?? "",
			popupClip: m.popupClip ?? m.cardClip ?? 0,
			og: m.og ?? "",
			labels: m.labels ?? [],
			link: m.link ?? "",
			id: m.id ?? titleFromFile(file).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
			title: m.title ?? titleFromFile(file),
			description: m.description ?? "",
			tags: m.tags ?? (ext === "gif" ? ["Motion"] : []),
			year: m.year ?? 0,
			date: m.year ? String(m.year) : "",
		};
	})
	.sort(
		(a, b) =>
			pinRank(a.id) - pinRank(b.id) ||                                 // the pinned cards first, in this order
			b.year - a.year ||                                               // newest year first
			titleNo(a.title) - titleNo(b.title) ||                           // then the number on the title (… - 01, - 02), no number first
			a.title.localeCompare(b.title, undefined, { numeric: true }),
	);

export { items, allTags, tagColor, tagColors, groupYear };
