import Scootch from "scootch";

export default function ScootchDev() {
	if (!import.meta.env.DEV) return null;
	return <Scootch />;
}
