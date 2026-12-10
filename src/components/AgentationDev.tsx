import { useEffect, useState, type ComponentType } from "react";

export default function AgentationDev() {
	const [Toolbar, setToolbar] = useState<ComponentType<{ endpoint?: string }> | null>(null);

	useEffect(() => {
		if (!import.meta.env.DEV) return;
		let active = true;
		import("agentation").then((mod) => {
			if (active) {
				setToolbar(() => mod.Agentation);
			}
		});
		return () => {
			active = false;
		};
	}, []);

	if (!import.meta.env.DEV || !Toolbar) return null;
	return <Toolbar endpoint="http://localhost:4747" />;
}
