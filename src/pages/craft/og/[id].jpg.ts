// The preview picture of each craft card (what X and LinkedIn show when its link is shared): the card's image, first frame only for a gif, 1200px wide.
import type { APIRoute } from "astro";
import sharp from "sharp";
import path from "node:path";
import { items } from "../../../utils/craftItems";

export function getStaticPaths() {
	return items.map((i) => ({ params: { id: i.id }, props: { file: i.file.split("#")[0], og: i.og } }));
}

export const GET: APIRoute = async ({ props }) => {
	const src = props.og ? path.join(process.cwd(), props.og as string) : path.join(process.cwd(), "src/assets/projects/craft", props.file as string);   // (a card can name its own preview picture)
	const buf = await sharp(src, { page: 0 }).resize({ width: 1200, withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 82 }).toBuffer();
	return new Response(new Uint8Array(buf), { headers: { "Content-Type": "image/jpeg" } });
};
